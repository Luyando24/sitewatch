const express = require("express");
const db = require("../db");
const { requireAuth, canAccessSite, hidesVendorRevenue, vendorOwnedSiteIds } = require("../auth");
const router = express.Router();

// Apply role-based tenancy scope.
//   isp               → only rows this ISP rents (tenant_org_id)
//   vendor / admin    → all rows at sites they own / all sites
function scopeTenantQuery(query, auth) {
  if (auth.role === "isp") {
    if (!auth.orgId) return null;
    return query.eq("tenant_org_id", auth.orgId);
  }
  if (auth.siteIds !== null) {
    if (auth.siteIds.length === 0) return null;
    return query.in("site_id", auth.siteIds);
  }
  return query;
}

// GET /api/tenants — tenants visible to the caller, with optional site filter
router.get("/", requireAuth, async (req, res) => {
  try {
    const { site_id } = req.query;
    if (site_id && !canAccessSite(req.auth, site_id)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    let query = db.from("tenants").select("*, sites(name, capacity)").eq("active", true);
    query = scopeTenantQuery(query, req.auth);
    if (!query) return res.json([]);
    if (site_id) query = query.eq("site_id", site_id);

    const { data, error } = await query.order("site_id");
    if (error) return res.status(500).json({ error: error.message });

    let rows = data || [];
    if (hidesVendorRevenue(req.auth)) {
      const hiddenSites = new Set(await vendorOwnedSiteIds());
      rows = rows.map((t) => (hiddenSites.has(t.site_id) ? { ...t, monthly_revenue: null } : t));
    }
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/tenants/utilization — tenancy ratio per visible site
router.get("/utilization", requireAuth, async (req, res) => {
  try {
    const { auth } = req;

    let sitesQuery = db.from("sites").select("id, name, capacity");
    if (auth.siteIds !== null) {
      if (auth.siteIds.length === 0) return res.json([]);
      sitesQuery = sitesQuery.in("id", auth.siteIds);
    }

    let tenantsQuery = db.from("tenants").select("site_id").eq("active", true);
    tenantsQuery = scopeTenantQuery(tenantsQuery, auth);
    if (!tenantsQuery) return res.json([]);

    const [{ data: sites }, { data: tenants }] = await Promise.all([sitesQuery, tenantsQuery]);

    const countBySite = {};
    (tenants || []).forEach((t) => {
      countBySite[t.site_id] = (countBySite[t.site_id] || 0) + 1;
    });

    const EXPANSION_THRESHOLD = 0.5; // below 50% = expansion opportunity

    const result = (sites || []).map((s) => {
      const count = countBySite[s.id] || 0;
      const ratio = s.capacity > 0 ? +(count / s.capacity).toFixed(2) : 0;
      return {
        site_id: s.id,
        site_name: s.name,
        capacity: s.capacity,
        tenant_count: count,
        utilization_pct: +(ratio * 100).toFixed(1),
        expansion_opportunity: ratio < EXPANSION_THRESHOLD,
      };
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/tenants/revenue — revenue per visible site
router.get("/revenue", requireAuth, async (req, res) => {
  try {
    let query = db
      .from("tenants")
      .select("site_id, monthly_revenue, sites(name)")
      .eq("active", true);
    query = scopeTenantQuery(query, req.auth);
    if (!query) return res.json([]);

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });

    let revenueRows = data || [];
    if (hidesVendorRevenue(req.auth)) {
      const hiddenSites = new Set(await vendorOwnedSiteIds());
      revenueRows = revenueRows.filter((t) => !hiddenSites.has(t.site_id));
    }

    const bySite = {};
    revenueRows.forEach((t) => {
      if (!bySite[t.site_id]) {
        bySite[t.site_id] = { site_id: t.site_id, site_name: t.sites?.name, monthly_revenue: 0 };
      }
      bySite[t.site_id].monthly_revenue += t.monthly_revenue;
    });

    res.json(Object.values(bySite));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
