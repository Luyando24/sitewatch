/**
 * POST /api/signup — create an account from a signed organization invite.
 *
 * The invite fixes the role and organization; the caller only chooses their
 * name, email and password. Nobody is ever created with unrestricted roles,
 * and every new account starts pending until the platform owner approves it.
 */
const express = require("express");
const db = require("../db");
const { verifyInvite } = require("../lib/invites");
const { isValidOrgRole } = require("../lib/org-roles");

const router = express.Router();

const MIN_PASSWORD = 8;

router.post("/", async (req, res) => {
  try {
    const { name, email, password, code } = req.body || {};
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanName = String(name || "").trim().slice(0, 80);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: "Enter a valid email address" });
    }
    if (typeof password !== "string" || password.length < MIN_PASSWORD) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters` });
    }

    const invite = verifyInvite(code);
    if (!invite) {
      return res.status(400).json({ error: "This invite code is invalid or has expired" });
    }
    if (invite.sub !== cleanEmail) {
      return res.status(400).json({ error: "This invite was issued for a different email address" });
    }

    const { data: org, error: orgError } = await db
      .from("organizations")
      .select("id, name, type, status")
      .eq("id", invite.org_id)
      .maybeSingle();
    if (orgError) return res.status(500).json({ error: orgError.message });
    if (!org || org.status !== "active") {
      return res.status(400).json({ error: "The organization for this invite is not active" });
    }
    if (!isValidOrgRole(org.type, invite.role)) {
      return res.status(400).json({ error: "This invite carries an invalid role" });
    }

    const { data, error } = await db.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      app_metadata: {
        role: invite.role,
        org_id: org.id,
        org_name: org.name,
        org_type: org.type,
        approval_status: "pending",
      },
      user_metadata: { name: cleanName || cleanEmail.split("@")[0] },
    });

    if (error) {
      const exists =
        error.code === "email_exists" ||
        /already (been )?registered|already exists/i.test(error.message || "");
      return res
        .status(exists ? 409 : 400)
        .json({ error: exists ? "An account with this email already exists" : error.message });
    }

    // Never return the password or a session; the client signs in explicitly.
    res.status(201).json({
      ok: true,
      email: data.user.email,
      role: invite.role,
      org: { id: org.id, name: org.name, type: org.type },
      approval_status: "pending",
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
