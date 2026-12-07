#!/usr/bin/env node
/**
 * Provision (or update) an admin user in Supabase Auth.
 *
 * Usage:
 *   node server/create-admin.js <email> <password> [role] [name] [org_id] [org_name] [org_type]
 *   node server/create-admin.js <email> [role]        # omit/"auto" password to generate one
 *
 * Role defaults to super_admin and is stored in app_metadata (server-controlled),
 * never user_metadata, so it is safe to use in RLS/authorization checks.
 * Optional org_id/org_name/org_type scope a vendor or ISP user to an organization.
 */
const crypto = require("crypto");
const db = require("./db");

function generatePassword() {
  return crypto.randomBytes(24).toString("base64url");
}

async function findUserByEmail(email) {
  const target = email.toLowerCase();
  const perPage = 200;
  for (let page = 1; ; page += 1) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const found = data.users.find((u) => u.email?.toLowerCase() === target);
    if (found) return found;
    if (data.users.length < perPage) return null;
  }
}

async function main() {
  const [emailArg, passwordArg, roleArg, nameArg, orgIdArg, orgNameArg, orgTypeArg] = process.argv.slice(2);
  if (!emailArg) {
    console.error("Usage: node server/create-admin.js <email> [password] [role] [name] [org_id] [org_name] [org_type]");
    process.exit(1);
  }

  const email = emailArg.trim().toLowerCase();
  const role = roleArg || "super_admin";
  const name = nameArg || email.split("@")[0].replace(/[._-]/g, " ");
  const generated = !passwordArg || passwordArg === "auto";
  const password = generated ? generatePassword() : passwordArg;

  const app_metadata = { role };
  if (orgIdArg) {
    app_metadata.org_id = orgIdArg;
    if (orgNameArg) app_metadata.org_name = orgNameArg;
    if (orgTypeArg) app_metadata.org_type = orgTypeArg;
  }
  const user_metadata = { name };

  let user;

  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata,
    user_metadata,
  });

  if (error) {
    const exists =
      error.code === "email_exists" ||
      /already (been )?registered|already exists/i.test(error.message || "");
    if (!exists) throw error;

    const existing = await findUserByEmail(email);
    if (!existing) throw error;

    const { data: updated, error: updateError } = await db.auth.admin.updateUserById(existing.id, {
      password,
      app_metadata,
      user_metadata,
      email_confirm: true,
    });
    if (updateError) throw updateError;

    user = updated.user;
    console.log(`Updated existing user ${email}`);
  } else {
    user = data.user;
    console.log(`Created user ${email}`);
  }

  console.log(`  id:   ${user.id}`);
  console.log(`  role: ${role}`);
  if (app_metadata.org_id) console.log(`  org:  ${app_metadata.org_id} (${app_metadata.org_type || "?"})`);
  if (generated) console.log(`  password: ${password}`);
}

main().catch((err) => {
  console.error(`\nFailed: ${err.message}\n`);
  process.exit(1);
});
