/**
 * Account creation shared by tenant onboarding and user management.
 * A manager chooses the initial password and hands it over out of band; the
 * API never stores or returns it. Accounts created here are approved on
 * creation because a manager is explicitly vouching for them.
 */
const db = require("../db");
const { isValidOrgRole } = require("./org-roles");

const MIN_PASSWORD = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanName(name, email) {
  const clean = String(name || "").trim().slice(0, 80);
  return clean || String(email || "").split("@")[0] || "User";
}

function validateAccountInput({ email, password, role }, org) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(cleanEmail)) return { error: "Enter a valid email address" };
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    return { error: `Password must be at least ${MIN_PASSWORD} characters` };
  }
  if (!isValidOrgRole(org.type, role)) {
    return { error: `The ${role} role is not valid for a ${org.type} organization` };
  }
  return { email: cleanEmail };
}

// Returns { user } on success or { status, error } for a rejected request.
async function createAccount({ org, name, email, password, role }) {
  const parsed = validateAccountInput({ email, password, role }, org);
  if (parsed.error) return { status: 400, error: parsed.error };

  const displayName = cleanName(name, parsed.email);
  const { data, error } = await db.auth.admin.createUser({
    email: parsed.email,
    password,
    email_confirm: true,
    app_metadata: {
      role,
      org_id: org.id,
      org_name: org.name,
      org_type: org.type,
      approval_status: "approved",
    },
    user_metadata: { name: displayName },
  });

  if (error) {
    const exists =
      error.code === "email_exists" ||
      /already (been )?registered|already exists/i.test(error.message || "");
    return {
      status: exists ? 409 : 400,
      error: exists ? "An account with this email already exists" : error.message,
    };
  }

  return {
    user: {
      id: data.user.id,
      email: data.user.email,
      name: displayName,
      role,
      org_id: org.id,
      org_name: org.name,
      org_type: org.type,
      approval_status: "approved",
    },
  };
}

module.exports = { createAccount, MIN_PASSWORD };
