const express = require("express");
const cache = require("../cache");
const screens = require("../screens");
const { requireAuth, requireModule, canAccessSite } = require("../auth");

const router = express.Router();

function isFresh(value) {
  return ["1", "true", "yes"].includes(String(value || "").toLowerCase());
}

// GET /api/overview — one payload for the Overview screen
router.get("/overview", requireAuth, requireModule("overview"), async (req, res) => {
  try {
    const key = `overview|${cache.scopeKey(req.auth)}`;
    if (isFresh(req.query.fresh)) cache.invalidate(key);

    const result = await cache.cached(key, () => screens.loadOverview(req.auth));
    cache.timing(res, result);
    res.json(result.value);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/environment/:siteId — one payload for the Environment screen
router.get("/environment/:siteId", requireAuth, requireModule("environment"), async (req, res) => {
  try {
    const { siteId } = req.params;
    if (!canAccessSite(req.auth, siteId)) return res.status(403).json({ error: "Forbidden" });

    const key = `env|site:${siteId}|${cache.scopeKey(req.auth)}`;
    if (isFresh(req.query.fresh)) cache.invalidate(key);

    const result = await cache.cached(key, () => screens.loadEnvironment(req.auth, siteId));
    cache.timing(res, result);
    res.json(result.value);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
