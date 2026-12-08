/**
 * Admin Demo Panel API (Direct DB / Socket Version)
 * Allows admin users to manually inject sensor readings for demo purposes.
 */
const express = require("express");
const db = require("../db");
const cache = require("../cache");
const { checkThresholds } = require("../alerts");
const { emitToSite, emitToSiteCategory } = require("../broadcast");
const { authenticateToken, canAccessSite } = require("../auth");
const settings = require("../lib/settings");
const router = express.Router();

const ADMIN_ROLES = ["admin", "super_admin"];

// Verify the caller holds a valid Supabase access token with an admin role and
// attach the organization-scoped site list used to authorize demo actions.
// Roles live in app_metadata (server-controlled), never user_metadata.
async function requireAdmin(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
    if (!token) return res.status(401).json({ error: "Missing access token" });

    const auth = await authenticateToken(token);
    if (!auth) return res.status(401).json({ error: "Invalid or expired token" });
    if (!ADMIN_ROLES.includes(auth.role)) {
      return res.status(403).json({ error: "Admin privileges required" });
    }
    if (auth.approvalStatus === "pending") {
      return res.status(403).json({
        error: "Your account is awaiting approval by the platform owner",
        code: "pending_approval",
      });
    }

    req.auth = auth;
    req.authUser = auth.user;
    next();
  } catch (err) {
    res.status(401).json({ error: "Authentication failed" });
  }
}

router.use(requireAdmin);

// Manual edits are a data source of their own: when the platform is set to
// hardware, the Control Center and Demo panels must not write readings.
async function allowManualSource(req, res, next) {
  try {
    if ((await settings.dataSource()) === "hardware") {
      return res.status(409).json({
        code: "source_locked",
        error: "Data source is set to Hardware — manual injections are disabled in System settings",
      });
    }
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function handleSingleInjection(io, siteId, category, metric, value) {
  const timestamp = new Date().toISOString();
  
  // Persist reading
  await db.from("readings").insert([{
    site_id: siteId,
    category,
    metric,
    value: parseFloat(value),
    unit: "manual",
    timestamp,
  }]);

  // Run threshold checks
  await checkThresholds(io, siteId, category, metric, parseFloat(value));

  // Push live reading to WebSocket clients
  if (io) {
    emitToSiteCategory(io, siteId, category, "reading", { siteId, category, metric, value: parseFloat(value), unit: "manual", timestamp });
  }

  // Update site status. Generator is tied to grid: running on any of grid,
  // solar or generator keeps the tower up.
  if (category === "power" && metric === "power_source") {
    const status = [1, 2, 3].includes(Number(value)) ? "up" : "degraded";
    await db.from("sites").update({ status }).eq("id", siteId);
    if (io) emitToSite(io, siteId, "site_status", { siteId, status });
  }
}

// The injected reading and any alert it opened must be visible to the next
// screen read, including the active-alert counts in the sites payload.
function invalidateAfterInjection(...siteIds) {
  for (const id of new Set(siteIds)) cache.invalidateAfterReading(id);
}

// POST /api/admin/inject — inject a custom sensor reading
router.post("/inject", allowManualSource, async (req, res) => {
  try {
    const { site_id, category, metric, value } = req.body;

    if (!site_id || !category || !metric || value === undefined) {
      return res.status(400).json({ error: "site_id, category, metric, and value are required" });
    }
    if (!canAccessSite(req.auth, site_id)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const io = req.app.get("io");
    await handleSingleInjection(io, site_id, category, metric, value);
    invalidateAfterInjection(site_id);

    res.json({ success: true, site_id, category, metric, value });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/scenario — trigger a pre-built demo scenario
router.post("/scenario", allowManualSource, async (req, res) => {
  try {
    const { scenario, site_id } = req.body;
    const io = req.app.get("io");

    const scenarios = {
      grid_outage: [
        { category: "power", metric: "power_source", value: 3 },
        { category: "power", metric: "grid_voltage", value: 0 },
      ],
      grid_restore: [
        { category: "power", metric: "power_source", value: 1 },
        { category: "power", metric: "grid_voltage", value: 230 },
      ],
      low_fuel: [
        { category: "fuel", metric: "diesel_level", value: 8 },
      ],
      fuel_theft: [
        { category: "fuel", metric: "diesel_level", value: 15 },
        { category: "fuel", metric: "theft_anomaly", value: 1 },
      ],
      high_temp: [
        { category: "environment", metric: "temperature", value: 52 },
        { category: "environment", metric: "smoke", value: 65 },
      ],
      flood: [
        { category: "environment", metric: "rainfall", value: 68 },
        { category: "environment", metric: "water_level", value: 32 },
      ],
      intrusion: [
        { category: "security", metric: "intrusion", value: 1 },
        { category: "security", metric: "motion", value: 1 },
        { category: "environment", metric: "door_open", value: 1 },
      ],
      refuel: [
        { category: "fuel", metric: "diesel_level", value: 92 },
      ],
    };

    const steps = scenarios[scenario];
    if (!steps) return res.status(400).json({ error: `Unknown scenario: ${scenario}` });

    const defaultSite = Array.isArray(req.auth.siteIds) ? req.auth.siteIds[0] : null;
    const siteId = site_id || defaultSite;
    if (!siteId) return res.status(400).json({ error: "Choose a tower in your organization" });
    if (!canAccessSite(req.auth, siteId)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    for (const step of steps) {
      await handleSingleInjection(io, siteId, step.category, step.metric, step.value);
    }
    invalidateAfterInjection(siteId);

    res.json({ success: true, scenario, site_id: siteId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/settings — platform-wide settings
router.get("/settings", async (req, res) => {
  try {
    const values = await settings.getSettings();
    res.json({ ...values, weather_api_configured: Boolean(process.env.OPENWEATHER_API_KEY) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/admin/settings — update platform-wide settings
router.patch("/settings", async (req, res) => {
  try {
    const body = req.body || {};
    const updates = {};

    if (body.weather_enabled !== undefined) {
      if (typeof body.weather_enabled !== "boolean") {
        return res.status(400).json({ error: "weather_enabled must be true or false" });
      }
      updates.weather_enabled = body.weather_enabled;
    }

    if (body.data_source !== undefined) {
      if (!settings.DATA_SOURCES.includes(body.data_source)) {
        return res.status(400).json({
          error: `data_source must be one of ${settings.DATA_SOURCES.join(", ")}`,
        });
      }
      updates.data_source = body.data_source;
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({ error: "Provide weather_enabled or data_source" });
    }

    let values = await settings.getSettings();
    for (const [key, value] of Object.entries(updates)) {
      values = await settings.setSetting(key, value);
    }
    res.json({ ...values, weather_api_configured: Boolean(process.env.OPENWEATHER_API_KEY) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
