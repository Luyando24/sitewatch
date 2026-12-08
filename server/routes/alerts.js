const express = require("express");
const db = require("../db");
const cache = require("../cache");
const screens = require("../screens");
const { requireAuth, canAccessSite } = require("../auth");
const rbac = require("../lib/rbac");
const router = express.Router();

// Roles scoped to some reading categories only act on the alerts in them.
function canHandleAlertType(auth, type) {
  const types = rbac.alertTypesFor(auth);
  return types === null || types.includes(type);
}

// GET /api/alerts — list alerts with filters
router.get("/", requireAuth, async (req, res) => {
  try {
    const { site_id, severity, type, active, limit = 100 } = req.query;

    if (site_id && !canAccessSite(req.auth, site_id)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const filters = { site_id, severity, type, active, limit };
    const key = screens.alertKey(req.auth, filters);
    if (["1", "true", "yes"].includes(String(req.query.fresh || "").toLowerCase())) {
      cache.invalidate(key);
    }

    const result = await cache.cached(key, () => screens.loadAlerts(req.auth, filters));
    cache.timing(res, result);
    res.json(result.value);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/alerts/:id/acknowledge — acknowledge an alert
router.patch("/:id/acknowledge", requireAuth, async (req, res) => {
  try {
    if (!req.auth.capabilities?.acknowledgeAlerts) {
      return res.status(403).json({ error: "Your role cannot acknowledge alerts" });
    }
    const { id } = req.params;
    const { acknowledged_by = "operator" } = req.body;

    const { data: existing } = await db.from("alerts").select("site_id, type").eq("id", id).single();
    if (!existing) return res.status(404).json({ error: "Alert not found" });
    if (!canAccessSite(req.auth, existing.site_id)) return res.status(403).json({ error: "Forbidden" });
    if (!canHandleAlertType(req.auth, existing.type)) return res.status(403).json({ error: "Forbidden" });

    const { data, error } = await db
      .from("alerts")
      .update({ acknowledged: true, acknowledged_by, acknowledged_at: new Date().toISOString() })
      .eq("id", id)
      .select()
      .single();

    if (error) return res.status(500).json({ error: error.message });
    cache.invalidateAfterAlert();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/alerts/:id/resolve — resolve an alert
router.patch("/:id/resolve", requireAuth, async (req, res) => {
  try {
    if (!req.auth.capabilities?.acknowledgeAlerts) {
      return res.status(403).json({ error: "Your role cannot resolve alerts" });
    }
    const { id } = req.params;

    const { data: existing } = await db.from("alerts").select("site_id, type").eq("id", id).single();
    if (!existing) return res.status(404).json({ error: "Alert not found" });
    if (!canAccessSite(req.auth, existing.site_id)) return res.status(403).json({ error: "Forbidden" });
    if (!canHandleAlertType(req.auth, existing.type)) return res.status(403).json({ error: "Forbidden" });

    const { data, error } = await db
      .from("alerts")
      .update({ resolved_at: new Date().toISOString(), acknowledged: true })
      .eq("id", id)
      .select()
      .single();

    if (error) return res.status(500).json({ error: error.message });
    cache.invalidateAfterAlert();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/alerts/summary — portfolio-wide alert summary
router.get("/summary", requireAuth, async (req, res) => {
  try {
    const key = `alerts|summary|${cache.scopeKey(req.auth)}`;
    if (["1", "true", "yes"].includes(String(req.query.fresh || "").toLowerCase())) {
      cache.invalidate(key);
    }

    const result = await cache.cached(key, async () => {
      let query = db
        .from("alerts")
        .select("site_id, type, severity, acknowledged, resolved_at")
        .is("resolved_at", null);
      const types = rbac.alertTypesFor(req.auth);
      if (types !== null) query = query.in("type", types.length ? types : ["__none__"]);
      if (req.auth.siteIds !== null) {
        if (req.auth.siteIds.length === 0) {
          return { total_active: 0, critical: 0, high: 0, medium: 0 };
        }
        query = query.in("site_id", req.auth.siteIds);
      }

      const { data, error } = await query;
      if (error) throw new Error(error.message);

      const active = (data || []).filter((a) => !a.acknowledged).length;
      const critical = (data || []).filter((a) => a.severity === "critical").length;
      const high = (data || []).filter((a) => a.severity === "high").length;

      return { total_active: active, critical, high, medium: (data || []).length - critical - high };
    });

    cache.timing(res, result);
    res.json(result.value);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
