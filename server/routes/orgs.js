const express = require("express");
const crypto = require("crypto");
const db = require("../db");
const cache = require("../cache");
const { requireAuth, requireRole } = require("../auth");
const { createAccount } = require("../lib/accounts");
const { normalizeAlertEmails, parseAlertEmailsInput } = require("../lib/alert-groups");
const router = express.Router();

const PLATFORM_MANAGERS = ["admin", "super_admin"];
const TENANT_TYPES = ["vendor", "isp"];
const PLANS = ["standard", "growth", "enterprise"];

function orgSlug(name) {
  const slug = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  return `org_${slug || crypto.randomBytes(3).toString("hex")}`;
}

async function uniqueOrgId(name) {
  const base = orgSlug(name);
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base}_${attempt}`;
    const { data } = await db.from("organizations").select("id").eq("id", candidate).maybeSingle();
    if (!data) return candidate;
  }
  return `${base}_${crypto.randomBytes(4).toString("hex")}`;
}

const TENANT_MANAGER_ROLES = ["org_admin", "vendor", "isp"];

function canManageOrgAlerts(auth, orgId) {
  return (
    PLATFORM_MANAGERS.includes(auth.role) ||
    (TENANT_MANAGER_ROLES.includes(auth.role) && auth.orgId === orgId)
  );
}

function isMissingAlertColumn(error) {
  return (
    error?.code === "42703" ||
    error?.code === "PGRST204" ||
    /alert_emails/.test(error?.message || "")
  );
}

function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}

async function loadOrgRouting(id) {
  const { data: org, error } = await db
    .from("organizations")
    .select("id, name, type")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!org) return null;

  // Read the routing column separately so the page still loads before the
  // migration adding it has been applied.
  let alertEmails = {};
  const { data: routing, error: routingError } = await db
    .from("organizations")
    .select("alert_emails")
    .eq("id", id)
    .maybeSingle();
  if (!routingError) alertEmails = normalizeAlertEmails(routing?.alert_emails);

  return { ...org, alert_emails: alertEmails, email_configured: emailConfigured() };
}

// GET /api/orgs — organizations directory with roll-up metrics (admin only)
router.get("/", requireAuth, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const [{ data: orgs }, { data: sites }, { data: tenants }] = await Promise.all([
      // Explicit columns: alert routing addresses stay out of the directory.
      db
        .from("organizations")
        .select("id, name, type, status, plan, monthly_fee, created_at")
        .order("type")
        .order("name"),
      db.from("sites").select("id, owner_org_id"),
      db.from("tenants").select("site_id, tenant_org_id, monthly_revenue").eq("active", true),
    ]);

    const sitesById = new Map((sites || []).map((s) => [s.id, s]));
    // The platform administrator sees revenue only from platform-owned towers.
    const hideVendorRevenue = req.auth.role === "admin";
    const platformOrgIds = new Set((orgs || []).filter((o) => o.type === "platform").map((o) => o.id));
    const platformSiteIds = new Set(
      (sites || []).filter((s) => platformOrgIds.has(s.owner_org_id)).map((s) => s.id)
    );

    const result = (orgs || []).map((org) => {
      const ownedSites = (sites || []).filter((s) => s.owner_org_id === org.id);
      const ownedIds = new Set(ownedSites.map((s) => s.id));
      const ownTenancies = (tenants || []).filter((t) => t.tenant_org_id === org.id);
      const vendorTenancies = (tenants || []).filter((t) => ownedIds.has(t.site_id));
      const tenancyRows = org.type === "isp" ? ownTenancies : vendorTenancies;
      const revenueRows = hideVendorRevenue
        ? tenancyRows.filter((t) => platformSiteIds.has(t.site_id))
        : tenancyRows;

      return {
        ...org,
        sites_owned: ownedSites.length,
        tenancies: tenancyRows.length,
        monthly_revenue: +(revenueRows.reduce((sum, t) => sum + (t.monthly_revenue || 0), 0)).toFixed(0),
      };
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/orgs — onboard a tenant (super admin only): create the
// organization and its first administrator in one step. Only organizations
// registered here are hosted on the platform; there is no public sign-up.
router.post("/", requireAuth, requireRole("super_admin"), async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.name || "").trim();
    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: "Organization name must be 2 to 80 characters" });
    }

    const type = String(body.type || "").trim().toLowerCase();
    if (!TENANT_TYPES.includes(type)) {
      return res.status(400).json({ error: "Organization type must be vendor or isp" });
    }

    const plan = String(body.plan || "standard").trim().toLowerCase();
    if (!PLANS.includes(plan)) {
      return res.status(400).json({ error: `Plan must be one of ${PLANS.join(", ")}` });
    }

    const monthlyFee = Number(body.monthly_fee ?? 0);
    if (!Number.isFinite(monthlyFee) || monthlyFee < 0) {
      return res.status(400).json({ error: "Monthly fee must be zero or more" });
    }

    const admin = body.admin || {};
    // The first account must be able to manage the organization's users.
    const role = String(admin.role || "org_admin").trim();

    const orgId = await uniqueOrgId(name);
    const { data: org, error: insertError } = await db
      .from("organizations")
      .insert({
        id: orgId,
        name,
        type,
        status: "active",
        plan,
        monthly_fee: monthlyFee,
      })
      .select("id, name, type, status, plan, monthly_fee, created_at")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        return res.status(409).json({ error: "An organization with this name already exists" });
      }
      return res.status(500).json({ error: insertError.message });
    }

    const created = await createAccount({
      org,
      name: admin.name,
      email: admin.email,
      password: admin.password,
      role,
    });
    if (created.error) {
      // Do not leave a tenant behind without its first administrator.
      await db.from("organizations").delete().eq("id", orgId);
      return res.status(created.status).json({ error: created.error });
    }

    cache.invalidateAfterTenancyChange();
    res.status(201).json({ org, user: created.user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/orgs/:id/alert-emails — alert email routing for one organization.
// Platform admins may read any organization; an org admin only their own.
router.get("/:id/alert-emails", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!canManageOrgAlerts(req.auth, id)) {
      return res.status(403).json({ error: "You can only manage alert routing for your own organization" });
    }
    const routing = await loadOrgRouting(id);
    if (!routing) return res.status(404).json({ error: "Organization not found" });
    res.json(routing);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/orgs/:id/alert-emails — replace per-group address lists.
router.patch("/:id/alert-emails", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!canManageOrgAlerts(req.auth, id)) {
      return res.status(403).json({ error: "You can only manage alert routing for your own organization" });
    }

    const parsed = parseAlertEmailsInput(req.body?.alert_emails);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const { data, error } = await db
      .from("organizations")
      .update({ alert_emails: parsed.value })
      .eq("id", id)
      .select("id, name, type, alert_emails")
      .single();

    if (error) {
      if (error.code === "PGRST116") return res.status(404).json({ error: "Organization not found" });
      if (isMissingAlertColumn(error)) {
        return res.status(500).json({
          error:
            "Organization alert emails are not provisioned — apply " +
            "supabase/migrations/20261207140000_org_alert_emails.sql in the Supabase SQL editor",
        });
      }
      return res.status(500).json({ error: error.message });
    }

    res.json({
      id: data.id,
      name: data.name,
      type: data.type,
      alert_emails: normalizeAlertEmails(data.alert_emails),
      email_configured: emailConfigured(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
