/**
 * Stateless, HMAC-signed organization invite codes.
 * The code binds an email address, role and organization, and is verified
 * server-side before any account is created. No secrets are stored client-side.
 */
const crypto = require("crypto");

function signingSecret() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.JWT_SECRET || "";
}

function signInvite({ email, role, org, ttlDays = 7 }) {
  const secret = signingSecret();
  if (!secret) throw new Error("Invite signing secret is not configured");

  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    kind: "org_invite",
    sub: String(email).trim().toLowerCase(),
    role,
    org_id: org.id,
    org_name: org.name,
    org_type: org.type,
    iat: now,
    exp: now + ttlDays * 24 * 60 * 60,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return { code: `${body}.${sig}`, payload };
}

function verifyInvite(code) {
  if (!code || typeof code !== "string") return null;
  const secret = signingSecret();
  if (!secret) return null;

  const [body, sig] = code.trim().split(".");
  if (!body || !sig) return null;

  const expected = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  const given = Buffer.from(sig);
  const want = Buffer.from(expected);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return null;

  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (payload?.v !== 1 || payload?.kind !== "org_invite") return null;
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
  if (!payload.sub || !payload.role || !payload.org_id) return null;
  return payload;
}

module.exports = { signInvite, verifyInvite };
