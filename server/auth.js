/**
 * Auth + tenant scoping.
 * Roles live in Supabase app_metadata (server-controlled):
 *   super_admin / admin : platform owner — sees every tower
 *   vendor              : tower owner — sees towers where sites.owner_org_id = org
 *   isp                 : operator — sees towers where they rent capacity (tenants.tenant_org_id)
 *   operator            : legacy full access (kept for backward compatibility)
 */
const db = require("./db");

const ADMIN_ROLES = ["admin", "super_admin"];

function roleFromUser(user) {
  const meta = user?.app_metadata || {};
  return meta.role || (Array.isArray(meta.roles) ? meta.roles[0] : null) || "operator";
}

function orgFromUser(user) {
  const meta = user?.app_metadata || {};
  return meta.org_id || meta.orgId || null;
}

// null = unrestricted (all sites); otherwise an array of allowed site ids.
async function allowedSiteIds(role, orgId) {
  if (ADMIN_ROLES.includes(role) || role === "operator") return null;
  if (!orgId) return [];

  if (role === "vendor") {
    const { data } = await db.from("sites").select("id").eq("owner_org_id", orgId);
    return (data || []).map((s) => s.id);
  }

  if (role === "isp") {
    const { data } = await db
      .from("tenants")
      .select("site_id")
      .eq("tenant_org_id", orgId)
      .eq("active", true);
    return [...new Set((data || []).map((t) => t.site_id))];
  }

  return [];
}

function tokenFromReq(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : null;
}

async function authenticateToken(token) {
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) return null;
  const role = roleFromUser(data.user);
  const orgId = orgFromUser(data.user);
  const siteIds = await allowedSiteIds(role, orgId);
  return {
    user: data.user,
    email: data.user.email,
    role,
    orgId,
    siteIds,
    isAdmin: ADMIN_ROLES.includes(role),
  };
}

async function requireAuth(req, res, next) {
  try {
    const token = tokenFromReq(req);
    if (!token) return res.status(401).json({ error: "Missing access token" });
    const auth = await authenticateToken(token);
    if (!auth) return res.status(401).json({ error: "Invalid or expired token" });
    req.auth = auth;
    next();
  } catch (err) {
    res.status(401).json({ error: "Authentication failed" });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return res.status(403).json({ error: "Insufficient privileges" });
    }
    next();
  };
}

function canAccessSite(auth, siteId) {
  if (!auth) return false;
  return auth.siteIds === null || auth.siteIds.includes(siteId);
}

module.exports = {
  ADMIN_ROLES,
  roleFromUser,
  orgFromUser,
  allowedSiteIds,
  authenticateToken,
  requireAuth,
  requireRole,
  canAccessSite,
};
