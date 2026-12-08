/**
 * Auth + tenant scoping.
 * Roles live in Supabase app_metadata (server-controlled). What each role may
 * see and do comes from the shared role catalog (server/lib/rbac.js), which
 * also drives the client sidebar and route guards.
 *
 * Scope:
 *   super_admin         : the platform owner — every tower on the platform
 *   admin / operator    : their own organization's towers; the platform
 *                         organization when no org is attached
 *   vendor              : towers the organization owns (sites.owner_org_id)
 *   isp                 : towers where the organization holds active tenancy
 *   org_admin           : scoped the same way as the organization type it manages
 *   noc / field_tech /
 *   security_analyst /
 *   commercial_analyst /
 *   viewer              : scoped to the towers visible to their organization
 */
const db = require("./db");
const crypto = require("crypto");
const rbac = require("./lib/rbac");

const ADMIN_ROLES = ["admin", "super_admin"];

const PLATFORM_ORG_TTL_MS = 60 * 1000;
let platformOrgCache = { id: null, at: 0 };

// `auth.getUser` is a network round trip to Supabase, paid on every API call.
// Verification results are cached briefly per token so a screen that fires
// several requests (or a client retry) does not re-verify each time. 30s keeps
// revoked tokens and role changes from lingering long.
const TOKEN_TTL_MS = 30 * 1000;
const TOKEN_CACHE_MAX = 500;
const tokenCache = new Map();

function tokenCacheKey(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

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

// Falls back to the platform organization for administrators provisioned
// without an explicit org_id (see create-admin.js).
async function platformOrgId() {
  if (platformOrgCache.at && Date.now() - platformOrgCache.at < PLATFORM_ORG_TTL_MS) {
    return platformOrgCache.id;
  }
  const { data } = await db
    .from("organizations")
    .select("id")
    .eq("type", "platform")
    .limit(1)
    .maybeSingle();
  platformOrgCache = { id: data?.id || null, at: Date.now() };
  return platformOrgCache.id;
}

async function orgTypeById(orgId) {
  const { data } = await db
    .from("organizations")
    .select("type")
    .eq("id", orgId)
    .maybeSingle();
  return data?.type || null;
}

async function ownedSiteIds(orgId) {
  const { data } = await db.from("sites").select("id").eq("owner_org_id", orgId);
  return (data || []).map((s) => s.id);
}

async function tenancySiteIds(orgId) {
  const { data } = await db
    .from("tenants")
    .select("site_id")
    .eq("tenant_org_id", orgId)
    .eq("active", true);
  return [...new Set((data || []).map((t) => t.site_id))];
}

// ISP organizations see the towers they rent; every other organization sees
// the towers it owns. The type is read from the database when the token does
// not carry it, so provisioned admins stay correctly scoped.
async function scopedSiteIds(orgId, orgType) {
  if (!orgId) return [];
  const type = orgType || (await orgTypeById(orgId));
  return type === "isp" ? tenancySiteIds(orgId) : ownedSiteIds(orgId);
}

// Always returns an array of site ids, or null for the platform owner, who is
// unrestricted. Every other role is limited to its own organization's towers.
async function allowedSiteIds(role, orgId, orgType) {
  if (role === "super_admin") return null;

  const scope = rbac.roleMeta(role)?.scope || "org";

  if (scope === "platform") {
    if (orgId) return scopedSiteIds(orgId, orgType);
    const platformId = await platformOrgId();
    return platformId ? ownedSiteIds(platformId) : [];
  }

  return scopedSiteIds(orgId, orgType);
}

// Revenue masking by role is gone with cross-org visibility: an administrator
// only ever reads tenancy rows for towers in its own organization's scope.

function tokenFromReq(req) {
  const header = req.headers.authorization || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : null;
}

async function authenticateToken(token) {
  const key = tokenCacheKey(token);
  const cached = tokenCache.get(key);
  if (cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached.auth;

  const { data, error } = await db.auth.getUser(token);
  if (error) {
    console.warn("Auth token rejected:", error.message);
    return null;
  }
  if (!data?.user) return null;
  const role = roleFromUser(data.user);
  const orgId = orgFromUser(data.user);
  const orgType = orgTypeFromUser(data.user) || (orgId ? await orgTypeById(orgId) : null);
  const approvalStatus = data.user.app_metadata?.approval_status || "approved";
  const siteIds = await allowedSiteIds(role, orgId, orgType);
  const auth = {
    user: data.user,
    email: data.user.email,
    role,
    orgId,
    orgType,
    approvalStatus,
    siteIds,
    isAdmin: ADMIN_ROLES.includes(role),
    modules: rbac.modulesFor(role),
    categories: rbac.categoriesFor(role),
    capabilities: rbac.capabilitiesFor(role),
  };

  tokenCache.set(key, { auth, at: Date.now() });
  if (tokenCache.size > TOKEN_CACHE_MAX) {
    const excess = tokenCache.size - TOKEN_CACHE_MAX;
    let dropped = 0;
    for (const oldKey of tokenCache.keys()) {
      tokenCache.delete(oldKey);
      if (++dropped >= excess) break;
    }
  }
  return auth;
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

// Deny a caller whose role does not include any of the named modules.
function requireModule(...modules) {
  return (req, res, next) => {
    if (!req.auth || !modules.some((module) => req.auth.modules?.includes(module))) {
      return res.status(403).json({ error: "Your role does not have access to this area" });
    }
    next();
  };
}

function requireCapability(capability) {
  return (req, res, next) => {
    if (!req.auth?.capabilities?.[capability]) {
      return res.status(403).json({ error: "Your role cannot perform this action" });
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
  platformOrgId,
  authenticateToken,
  requireAuth,
  requireRole,
  requireModule,
  requireCapability,
  canAccessSite,
};
