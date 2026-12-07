const express = require("express");
const db = require("../db");
const { checkThresholds } = require("../alerts");
const { requireAuth, canAccessSite } = require("../auth");
const { emitToSite } = require("../broadcast");
const { assessFlood, trendFrom } = require("../lib/flood");
const { forecastsForSites } = require("../lib/weather");
const settings = require("../lib/settings");
const { authenticateDevice, touchDevice } = require("../lib/devices");
const { parsePayload } = require("../lib/ingest");
const router = express.Router();

// Memory store for previous diesel levels to detect theft anomalies
const prevDiesel = {};
const THEFT_DROP_THRESHOLD = 25;

// Per-device rate limit — one Arduino batching every 30s stays far below this.
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT = 120;
const deviceHits = new Map();

function allowDevice(deviceId) {
  const now = Date.now();
  const hits = (deviceHits.get(deviceId) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) {
    deviceHits.set(deviceId, hits);
    return false;
  }
  hits.push(now);
  deviceHits.set(deviceId, hits);
  return true;
}

// GET /api/readings — historical readings with filters
router.get("/", requireAuth, async (req, res) => {
  try {
    const { site_id, category, metric, from, to, limit = 500 } = req.query;

    if (site_id && !canAccessSite(req.auth, site_id)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    let query = db.from("readings").select("*").order("timestamp", { ascending: false }).limit(parseInt(limit));

    if (req.auth.siteIds !== null) {
      if (req.auth.siteIds.length === 0) return res.json([]);
      query = query.in("site_id", req.auth.siteIds);
    }
    if (site_id) query = query.eq("site_id", site_id);
    if (category) query = query.eq("category", category);
    if (metric) query = query.eq("metric", metric);
    if (from) query = query.gte("timestamp", from);
    if (to) query = query.lte("timestamp", to);

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });
    res.json(data || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/readings/latest — latest reading per metric for a site
router.get("/latest", requireAuth, async (req, res) => {
  try {
    const { site_id } = req.query;
    if (!site_id) return res.status(400).json({ error: "site_id required" });
    if (!canAccessSite(req.auth, site_id)) return res.status(403).json({ error: "Forbidden" });

    const { data, error } = await db
      .from("readings")
      .select("category, metric, value, unit, timestamp")
      .eq("site_id", site_id)
      .order("timestamp", { ascending: false })
      .limit(300);

    if (error) return res.status(500).json({ error: error.message });

    const latest = {};
    (data || []).forEach((r) => {
      const k = `${r.category}:${r.metric}`;
      if (!latest[k]) latest[k] = r;
    });

    res.json(Object.values(latest));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/readings/flood-risk — current flood assessment per accessible site
router.get("/flood-risk", requireAuth, async (req, res) => {
  try {
    const siteIds = req.auth.siteIds;
    if (siteIds !== null && siteIds.length === 0) return res.json([]);

    let siteQuery = db.from("sites").select("id, name, latitude, longitude").order("id");
    if (siteIds !== null) siteQuery = siteQuery.in("id", siteIds);
    const { data: sites, error: sitesError } = await siteQuery;
    if (sitesError) return res.status(500).json({ error: sitesError.message });
    if (!sites?.length) return res.json([]);

    const { data, error } = await db
      .from("readings")
      .select("site_id, metric, value, timestamp")
      .eq("category", "environment")
      .in("metric", ["rainfall", "water_level"])
      .in("site_id", sites.map((s) => s.id))
      .order("timestamp", { ascending: false })
      .limit(sites.length * 60);

    if (error) return res.status(500).json({ error: error.message });

    const series = new Map(); // `${site}|${metric}` → newest-first rows
    (data || []).forEach((row) => {
      const key = `${row.site_id}|${row.metric}`;
      const list = series.get(key) || [];
      if (list.length < 12) list.push(row);
      series.set(key, list);
    });

    const now = Date.now();
    const forecasts = await forecastsForSites(sites);
    const rows = sites.map((site) => {
      const rain = series.get(`${site.id}|rainfall`) || [];
      const water = series.get(`${site.id}|water_level`) || [];
      const latestWater = water[0];
      const latestRain = rain[0];
      const waterLevel = latestWater ? Number(latestWater.value) : null;
      const rainfall = latestRain ? Number(latestRain.value) : null;
      const { level, score } = assessFlood({ waterLevel, rainfall });

      // Weather forecast extends the risk window: heavy rain that has not
      // reached the site yet still predicts flooding within the next hours.
      const weather = forecasts[site.id] || null;
      const forecastRate = weather
        ? Math.max(Number(weather.max_rate_mm_h) || 0, (Number(weather.rain_next_6h_mm) || 0) / 6)
        : 0;
      const predicted = assessFlood({
        waterLevel,
        rainfall: Math.max(Number(rainfall) || 0, forecastRate),
      });

      const reportedAt =
        [latestWater?.timestamp, latestRain?.timestamp].filter(Boolean).sort().pop() || null;
      const ageMinutes = reportedAt ? Math.round((now - new Date(reportedAt).getTime()) / 60000) : null;

      return {
        site_id: site.id,
        name: site.name,
        water_level: waterLevel,
        rainfall,
        level,
        score,
        predicted_level: predicted.level,
        predicted_score: predicted.score,
        forecast_rate_mm_h: Math.round(forecastRate * 10) / 10,
        weather,
        trend: trendFrom(water.slice(0, 10).reverse().map((r) => Number(r.value))),
        reported_at: reportedAt,
        stale: ageMinutes === null || ageMinutes > 15,
      };
    });

    rows.sort(
      (a, b) =>
        Math.max(b.score, b.predicted_score) - Math.max(a.score, a.predicted_score) ||
        a.site_id.localeCompare(b.site_id)
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/readings/power-source-timeline — power switching history
router.get("/power-source-timeline", requireAuth, async (req, res) => {
  try {
    const { site_id, from, to } = req.query;
    if (!site_id) return res.status(400).json({ error: "site_id required" });
    if (!canAccessSite(req.auth, site_id)) return res.status(403).json({ error: "Forbidden" });

    let query = db
      .from("readings")
      .select("value, unit, timestamp")
      .eq("site_id", site_id)
      .eq("category", "power")
      .eq("metric", "power_source")
      .order("timestamp", { ascending: true });

    if (from) query = query.gte("timestamp", from);
    if (to) query = query.lte("timestamp", to);

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: error.message });

    const sourceMap = { 1: "Grid", 2: "Solar", 3: "Generator" };
    const timeline = [];
    let prev = null;
    (data || []).forEach((r) => {
      const label = sourceMap[r.value] || "Unknown";
      if (label !== prev) {
        timeline.push({ source: label, timestamp: r.timestamp, value: r.value });
        prev = label;
      }
    });

    res.json(timeline);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/readings/power-utilization — % time on each source
router.get("/power-utilization", requireAuth, async (req, res) => {
  try {
    const { site_id, period = "weekly" } = req.query;
    if (!site_id) return res.status(400).json({ error: "site_id required" });
    if (!canAccessSite(req.auth, site_id)) return res.status(403).json({ error: "Forbidden" });

    const daysMap = { daily: 1, weekly: 7, monthly: 30, quarterly: 90, yearly: 365 };
    const days = daysMap[period] || 7;
    const since = new Date(Date.now() - days * 86400000).toISOString();

    const { data, error } = await db
      .from("readings")
      .select("value")
      .eq("site_id", site_id)
      .eq("category", "power")
      .eq("metric", "power_source")
      .gte("timestamp", since);

    if (error) return res.status(500).json({ error: error.message });

    const counts = { Grid: 0, Solar: 0, Generator: 0 };
    const sourceMap = { 1: "Grid", 2: "Solar", 3: "Generator" };
    (data || []).forEach((r) => {
      const s = sourceMap[r.value];
      if (s) counts[s]++;
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    const result = Object.entries(counts).map(([source, count]) => ({
      source, count, pct: +((count / total) * 100).toFixed(1),
    }));

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/readings/submit — hardware ingest.
// Only active when the data source is "hardware", and only with a valid device
// key (x-device-key). The device decides the tower; a payload site id must agree.
// Accepts one reading or { readings: [...] } (max 50).
router.post("/submit", async (req, res) => {
  try {
    const source = await settings.dataSource();
    if (source !== "hardware") {
      return res.status(409).json({
        code: "source_locked",
        error:
          "Data source is set to Control Center — switch to Hardware in System settings " +
          "to accept device readings",
      });
    }

    const auth = await authenticateDevice(req.get("x-device-key"));
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    const device = auth.device;

    if (!allowDevice(device.id)) {
      return res.status(429).json({ error: "Too many readings from this device — limit is 120 per minute" });
    }

    const parsed = parsePayload(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    if (parsed.siteId && parsed.siteId !== device.site_id) {
      return res.status(400).json({ error: `This device is registered to ${device.site_id}` });
    }

    const siteId = device.site_id;
    const io = req.app.get("io");
    let accepted = 0;

    for (const reading of parsed.readings) {
      // ── Fuel theft detection ──────────────────────────────────────────────
      if (reading.category === "fuel" && reading.metric === "diesel_level") {
        const prev = prevDiesel[siteId];
        if (prev !== undefined && prev - reading.value > THEFT_DROP_THRESHOLD) {
          await db.from("readings").insert([{
            site_id: siteId,
            category: "fuel",
            metric: "theft_anomaly",
            value: 1,
            unit: "bool",
            timestamp: reading.timestamp,
          }]);
          await checkThresholds(io, siteId, "fuel", "theft_anomaly", 1);
        }
        prevDiesel[siteId] = reading.value;
      }

      const { error } = await db.from("readings").insert([{
        site_id: siteId,
        category: reading.category,
        metric: reading.metric,
        value: reading.value,
        unit: reading.unit,
        timestamp: reading.timestamp,
      }]);
      if (error) return res.status(500).json({ error: error.message });

      // ── Alert logic ───────────────────────────────────────────────────────
      await checkThresholds(io, siteId, reading.category, reading.metric, reading.value);

      // ── Push live reading to scoped WebSocket clients ────────────────────
      if (io) emitToSite(io, siteId, "reading", { siteId, ...reading });

      // ── Update site status ────────────────────────────────────────────────
      if (reading.category === "power" && reading.metric === "power_source") {
        const status = reading.value === 1 || reading.value === 2 ? "up" : "degraded";
        await db.from("sites").update({ status }).eq("id", siteId);
        if (io) emitToSite(io, siteId, "site_status", { siteId, status });
      }
      accepted += 1;
    }

    await touchDevice(device);
    res.json({ success: true, site_id: siteId, accepted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
