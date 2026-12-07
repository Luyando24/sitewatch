/**
 * Auth + tenant scoping.
 * Roles live in Supabase app_metadata (server-controlled):
 *   super_admin / admin : platform owner — sees every tower
 *   vendor              : tower owner — sees towers where sites.owner_org_id = org
 *   isp                 : operator — sees towers where they rent capacity (tenants.tenant_org_id)
 *   org_admin           : manages users for one organization; sees that org's towers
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

function orgTypeFromUser(user) {
  const meta = user?.app_metadata || {};
  return meta.org_type || meta.orgType || null;
}

// null = unrestricted (all sites); otherwise an array of allowed site ids.
// org_admin manages users for one organization and views towers the same way
// the organization itself is scoped (owned sites for vendors, tenancies for ISPs).
async function allowedSiteIds(role, orgId, orgType) {
  if (ADMIN_ROLES.includes(role) || role === "operator") return null;
  if (!orgId) return [];

  if (role === "vendor" || (role === "org_admin" && orgType === "vendor")) {
    const { data } = await db.from("sites").select("id").eq("owner_org_id", orgId);
    return (data || []).map((s) => s.id);
  }

  if (role === "isp" || (role === "org_admin" && orgType === "isp")) {
    const { data } = await db
      .from("tenants")
      .select("site_id")
      .eq("tenant_org_id", orgId)
      .eq("active", true);
    return [...new Set((data || []).map((t) => t.site_id))];
  }

  return [];
}

// Revenue earned by vendor-owned towers is commercially sensitive: the
// platform administrator keeps operational visibility but not that revenue.
// The platform owner (super_admin), vendors, ISPs and org admins are unchanged.
function hidesVendorRevenue(auth) {
  return auth?.role === "admin";
}

async function vendorOwnedSiteIds() {
  const { data: vendorOrgs } = await db.from("organizations").select("id").eq("type", "vendor");
  const orgIds = (vendorOrgs || []).map((org) => org.id);
  if (!orgIds.length) return [];
  const { data } = await db.from("sites").select("id").in("owner_org_id", orgIds);
  return (data || []).map((site) => site.id);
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
  const orgType = orgTypeFromUser(data.user);
  const approvalStatus = data.user.app_metadata?.approval_status || "approved";
  const siteIds = await allowedSiteIds(role, orgId, orgType);
  return {
    user: data.user,
    email: data.user.email,
    role,
    orgId,
    orgType,
    approvalStatus,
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
    if (auth.approvalStatus === "pending") {
      return res.status(403).json({
        error: "Your account is awaiting approval by the platform owner",
        code: "pending_approval",
      });
    }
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
  orgTypeFromUser,
  allowedSiteIds,
  hidesVendorRevenue,
  vendorOwnedSiteIds,
  authenticateToken,
  requireAuth,
  requireRole,
  canAccessSite,
};
