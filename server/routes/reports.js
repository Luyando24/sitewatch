const express = require("express");
const db = require("../db");
const cache = require("../cache");
const screens = require("../screens");
const { requireAuth, requireModule } = require("../auth");
const predictive = require("../predictive");
const router = express.Router();

// Sites the caller may see (null siteIds = all). Returns rows for `cols`.
async function scopedSites(auth, cols) {
  let query = db.from("sites").select(cols);
  if (auth.siteIds !== null) {
    if (auth.siteIds.length === 0) return [];
    query = query.in("id", auth.siteIds);
  }
  const { data } = await query;
  return data || [];
}

// GET /api/reports/sla — SLA compliance report
router.get("/sla", requireAuth, requireModule("reports"), async (req, res) => {
  try {
    const { from, to } = req.query;
    const since = from || new Date(Date.now() - 30 * 86400000).toISOString();
    const until = to || new Date().toISOString();

    const sites = await scopedSites(req.auth, "id, name");
    const { data: targets } = await db.from("sla_targets").select("*");

    const targetMap = {};
    (targets || []).forEach((t) => (targetMap[t.site_id] = t.target_uptime_pct));

    const results = await Promise.all(
      (sites || []).map(async (site) => {
        const { data: readings } = await db
          .from("readings")
          .select("value")
          .eq("site_id", site.id)
          .eq("category", "power")
          .eq("metric", "power_source")
          .gte("timestamp", since)
          .lte("timestamp", until);

        const total = (readings || []).length;
        const up = (readings || []).filter((r) => r.value > 0).length;
        const uptime = total > 0 ? +((up / total) * 100).toFixed(2) : 100;
        const target = targetMap[site.id] || 99.5;
        const compliant = uptime >= target;

        return {
          site_id: site.id,
          site_name: site.name,
          uptime_pct: uptime,
          target_pct: target,
          compliant,
          gap: +(uptime - target).toFixed(2),
          total_readings: total,
        };
      })
    );

    res.json({ from: since, to: until, sites: results });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reports/sla/csv — export SLA as CSV
router.get("/sla/csv", requireAuth, requireModule("reports"), async (req, res) => {
  try {
    const { from, to } = req.query;
    const since = from || new Date(Date.now() - 30 * 86400000).toISOString();
    const until = to || new Date().toISOString();

    const sites = await scopedSites(req.auth, "id, name");
    const { data: targets } = await db.from("sla_targets").select("*");
    const targetMap = {};
    (targets || []).forEach((t) => (targetMap[t.site_id] = t.target_uptime_pct));

    const rows = await Promise.all(
      (sites || []).map(async (site) => {
        const { data: readings } = await db
          .from("readings")
          .select("value")
          .eq("site_id", site.id)
          .eq("category", "power")
          .eq("metric", "power_source")
          .gte("timestamp", since)
          .lte("timestamp", until);

        const total = (readings || []).length;
        const up = (readings || []).filter((r) => r.value > 0).length;
        const uptime = total > 0 ? +((up / total) * 100).toFixed(2) : 100;
        const target = targetMap[site.id] || 99.5;
        return `${site.id},${site.name},${uptime},${target},${uptime >= target ? "COMPLIANT" : "NON-COMPLIANT"},${(uptime - target).toFixed(2)}`;
      })
    );

    const csv = [
      "Site ID,Site Name,Uptime %,Target %,Status,Gap %",
      ...rows,
    ].join("\n");

    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename=sla_report_${Date.now()}.csv`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reports/executive — portfolio KPIs
router.get("/executive", requireAuth, requireModule("reports"), async (req, res) => {
  try {
    const key = `exec|${cache.scopeKey(req.auth)}`;
    if (["1", "true", "yes"].includes(String(req.query.fresh || "").toLowerCase())) {
      cache.invalidate(key);
    }
    const result = await cache.cached(key, () => screens.loadExecutive(req.auth));
    cache.timing(res, result);
    res.json(result.value);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/reports/predictive — maintenance assessments.
// Deterministic projections are always computed; AI plans and reference
// guidance are added when Groq / Exa are configured. `?refresh=1` bypasses the
// report and AI caches (used by the manual refresh action).
router.get("/predictive", requireAuth, requireModule("reports", "power"), async (req, res) => {
  try {
    const flag = (name) =>
      ["1", "true", "yes"].includes(String(req.query[name] || "").toLowerCase());
    const flags = await predictive.getReport(req.auth, { force: flag("refresh"), ai: flag("ai") });
    res.json(flags);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
