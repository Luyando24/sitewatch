/**
 * /api/users — organization-scoped user and role management.
 *
 * Authorization (server-enforced, roles from app_metadata, catalog from
 * server/lib/rbac.js):
 *   super_admin          : every user; may modify platform administrators
 *   admin                : every user; may not modify platform administrators
 *   org_admin/vendor/isp : only users of their own organization
 *
 * Self-service roles never include super_admin or the legacy operator role.
 */
const express = require("express");
const db = require("../db");
const { requireAuth } = require("../auth");
const { createAccount } = require("../lib/accounts");
const { isValidOrgRole, rolesForOrgType } = require("../lib/org-roles");

const router = express.Router();

const PROTECTED_ROLES = ["super_admin", "operator"];
const BAN_DURATION = "876000h"; // ~100 years; "none" lifts the ban

function isPlatformManager(auth) {
  return auth.role === "super_admin" || auth.role === "admin";
}

function serialize(user) {
  const meta = user.app_metadata || {};
  const bannedUntil = user.banned_until ? new Date(user.banned_until) : null;
  const suspended = Boolean(bannedUntil && bannedUntil > new Date());
  return {
    id: user.id,
    email: user.email,
    name: user.user_metadata?.name || user.email?.split("@")[0] || "User",
    role: meta.role || (Array.isArray(meta.roles) ? meta.roles[0] : null) || "operator",
    org_id: meta.org_id || null,
    org_name: meta.org_name || null,
    org_type: meta.org_type || null,
    approval_status: meta.approval_status || "approved",
    status: suspended ? "suspended" : "active",
    banned_until: suspended ? user.banned_until : null,
    created_at: user.created_at || null,
    last_sign_in_at: user.last_sign_in_at || null,
  };
}

async function listAllUsers() {
  const perPage = 200;
  const users = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < perPage) return users;
  }
}

router.use(requireAuth, (req, res, next) => {
  if (!req.auth.capabilities?.manageUsers) {
    return res.status(403).json({ error: "User management requires an administrator role" });
  }
  if (!isPlatformManager(req.auth) && !req.auth.orgId) {
    return res.status(403).json({ error: "This account is not attached to an organization" });
  }
  next();
});

// GET /api/users/roles — roles a manager can assign, grouped by org type.
// The client uses the same catalog, but this keeps the API self-describing.
router.get("/roles", (req, res) => {
  res.json({
    platform: rolesForOrgType("platform"),
    vendor: rolesForOrgType("vendor"),
    isp: rolesForOrgType("isp"),
  });
});

// GET /api/users — users visible to the caller
router.get("/", async (req, res) => {
  try {
    const rows = (await listAllUsers()).map(serialize);

    let visible = rows;
    if (!isPlatformManager(req.auth)) {
      visible = rows.filter((u) => u.org_id && u.org_id === req.auth.orgId);
    } else if (req.query.org_id) {
      visible = rows.filter((u) => u.org_id === req.query.org_id);
    }

    visible.sort(
      (a, b) =>
        (a.org_name || "").localeCompare(b.org_name || "") ||
        String(a.email || "").localeCompare(String(b.email || ""))
    );
    res.json(visible);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/users — create an account inside an organization. A manager sets
// the initial password and hands it over; the account is approved immediately.
// Platform managers choose the organization, org admins are pinned to their own.
router.post("/", async (req, res) => {
  try {
    const body = req.body || {};
    const role = String(body.role || "").trim();
    if (PROTECTED_ROLES.includes(role)) {
      return res.status(400).json({ error: "This role cannot be created here" });
    }

    const orgId = isPlatformManager(req.auth) ? String(body.org_id || "").trim() : req.auth.orgId;
    if (!orgId) return res.status(400).json({ error: "Choose an organization for the account" });

    const { data: org, error } = await db
      .from("organizations")
      .select("id, name, type, status")
      .eq("id", orgId)
      .maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!org) return res.status(404).json({ error: "Organization not found" });
    if (org.status !== "active") {
      return res.status(400).json({ error: "This organization is suspended" });
    }
    if (org.type === "platform" && req.auth.role !== "super_admin") {
      return res.status(403).json({ error: "Only the platform owner can create platform accounts" });
    }

    const created = await createAccount({
      org,
      name: body.name,
      email: body.email,
      password: body.password,
      role,
    });
    if (created.error) return res.status(created.status).json({ error: created.error });

    res.status(201).json(created.user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/users/:id — change role and/or suspend/reactivate
router.patch("/:id", async (req, res) => {
  try {
    const { data, error } = await db.auth.admin.getUserById(req.params.id);
    if (error || !data?.user) return res.status(404).json({ error: "User not found" });
    const target = data.user;
    const meta = target.app_metadata || {};
    const targetRole = meta.role || (Array.isArray(meta.roles) ? meta.roles[0] : null) || "operator";
    let targetOrgType = meta.org_type || null;
    if (!targetOrgType && meta.org_id) {
      const { data: org } = await db
        .from("organizations")
        .select("type")
        .eq("id", meta.org_id)
        .maybeSingle();
      targetOrgType = org?.type || null;
    }

    if (target.id === req.auth.user.id) {
      return res.status(400).json({ error: "You cannot change your own access" });
    }
    if (PROTECTED_ROLES.includes(targetRole)) {
      return res.status(403).json({
        error:
          targetRole === "super_admin"
            ? "Platform owner accounts are provisioned outside this module"
            : "Legacy operator accounts are provisioned outside this module",
      });
    }
    if (targetRole === "admin" && req.auth.role !== "super_admin") {
      return res.status(403).json({ error: "Only the platform owner can modify platform administrators" });
    }
    if (!isPlatformManager(req.auth)) {
      if (!req.auth.orgId || meta.org_id !== req.auth.orgId) {
        return res.status(403).json({ error: "You can only manage users in your organization" });
      }
      if (!isValidOrgRole(targetOrgType, targetRole)) {
        return res.status(403).json({ error: "You cannot modify this account" });
      }
    }

    const updates = {};
    let changed = false;

    if (req.body?.active !== undefined && typeof req.body.active !== "boolean") {
      return res.status(400).json({ error: "The active flag must be a boolean" });
    }
    if (req.body?.approve !== undefined && typeof req.body.approve !== "boolean") {
      return res.status(400).json({ error: "The approve flag must be a boolean" });
    }

    if (req.body?.approve === true) {
      if (req.auth.role !== "super_admin") {
        return res.status(403).json({ error: "Only the platform owner can approve new accounts" });
      }
      updates.app_metadata = { ...meta, approval_status: "approved" };
      changed = true;
    }

    if (req.body?.role !== undefined && req.body.role !== targetRole) {
      if (!isValidOrgRole(targetOrgType, req.body.role)) {
        return res.status(400).json({ error: `The ${req.body.role} role is not valid for this organization` });
      }
      updates.app_metadata = { ...(updates.app_metadata || meta), role: req.body.role };
      changed = true;
    }

    if (req.body?.active !== undefined) {
      updates.ban_duration = req.body.active ? "none" : BAN_DURATION;
      changed = true;
    }

    if (!changed) return res.status(400).json({ error: "No changes provided" });

    const { data: updated, error: updateError } = await db.auth.admin.updateUserById(target.id, updates);
    if (updateError) return res.status(400).json({ error: updateError.message });

    res.json(serialize(updated.user));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
