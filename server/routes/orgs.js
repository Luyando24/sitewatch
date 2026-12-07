const express = require("express");
const db = require("../db");
const { requireAuth, requireRole } = require("../auth");
const router = express.Router();

// GET /api/orgs — organizations directory with roll-up metrics (admin only)
router.get("/", requireAuth, requireRole("admin", "super_admin"), async (req, res) => {
  try {
    const [{ data: orgs }, { data: sites }, { data: tenants }] = await Promise.all([
      db.from("organizations").select("*").order("type").order("name"),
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

module.exports = router;
