/**
 * Alert threshold logic — runs every time a reading is persisted.
 * Emits alerts via the io socket for immediate frontend notification.
 */
const db = require("./db");
const { emitToSite } = require("./broadcast");
const { sendAlertEmail } = require("./notifications");

const round1 = (v) => Math.round(Number(v) * 10) / 10;

// Track recently fired alerts to avoid flooding
const recentAlerts = new Map(); // key: `${siteId}:${type}` → last timestamp

// Flood alerts dedupe per severity so a rising water level can escalate
// (watch → warning → critical) without waiting out a single cooldown.
const FLOOD_TYPES = new Set(["flooding", "flood_watch"]);

async function checkThresholds(io, siteId, category, metric, value) {
  const baseKey = `${siteId}:${category}:${metric}`;
  const now = Date.now();
  const cooldown = 5 * 60 * 1000; // 5-minute cooldown per alert type

  let alert = null;

  // ── Power ──────────────────────────────────────────────────────────────────
  if (category === "power" && metric === "grid_voltage" && value === 0) {
    // Grid voltage is 0 → outage handled by power_source, skip
  }

  // ── Fuel ───────────────────────────────────────────────────────────────────
  if (category === "fuel" && metric === "diesel_level") {
    if (value < 10) {
      alert = {
        site_id: siteId, type: "low_fuel", severity: "critical",
        message: `Diesel level critically low at ${round1(value)}% — immediate refuel required`,
      };
    } else if (value < 20) {
      alert = {
        site_id: siteId, type: "low_fuel", severity: "high",
        message: `Diesel level low at ${round1(value)}% — schedule refuel`,
      };
    }
  }

  // Fuel theft detection: rapid drop flag (set from mqtt.js)
  if (category === "fuel" && metric === "theft_anomaly" && value === 1) {
    alert = {
      site_id: siteId, type: "fuel_theft", severity: "critical",
      message: `Fuel theft anomaly detected — diesel dropped faster than expected burn rate`,
    };
  }

  // ── Environment ────────────────────────────────────────────────────────────
  if (category === "environment" && metric === "temperature") {
    if (value > 50) {
      alert = {
        site_id: siteId, type: "high_temperature", severity: "critical",
        message: `Critical temperature ${round1(value)}°C — equipment at risk`,
      };
    } else if (value > 45) {
      alert = {
        site_id: siteId, type: "high_temperature", severity: "high",
        message: `High temperature ${round1(value)}°C at site`,
      };
    }
  }

  if (category === "environment" && metric === "smoke" && value > 40) {
    alert = {
      site_id: siteId, type: "fire_smoke", severity: "critical",
      message: `Smoke/fire alert — smoke level ${round1(value)} ppm`,
    };
  }

  if (category === "environment" && metric === "equipment_fault" && value === 1) {
    alert = {
      site_id: siteId, type: "equipment_fault", severity: "medium",
      message: `Equipment fault reported at site`,
    };
  }

  // Flooding: standing water is the direct hazard, rainfall is the lead signal.
  if (category === "environment" && metric === "water_level") {
    if (value >= 30) {
      alert = {
        site_id: siteId, type: "flooding", severity: "critical",
        message: `Flooding at site — water level ${round1(value)} cm; power cabinets and backhaul at risk`,
      };
    } else if (value >= 15) {
      alert = {
        site_id: siteId, type: "flooding", severity: "high",
        message: `Flood water rising — ${round1(value)} cm around site equipment`,
      };
    } else if (value >= 5) {
      alert = {
        site_id: siteId, type: "flooding", severity: "medium",
        message: `Flood watch — water level ${round1(value)} cm at site`,
      };
    }
  }

  if (category === "environment" && metric === "rainfall" && value >= 20) {
    const torrential = value >= 40;
    alert = {
      site_id: siteId,
      type: "flood_watch",
      severity: torrential ? "high" : "medium",
      message: torrential
        ? `Torrential rainfall ${round1(value)} mm/h — flooding likely; backhaul and grid power at risk`
        : `Heavy rainfall ${round1(value)} mm/h — monitor flood risk around the site`,
    };
  }

  // ── Security ───────────────────────────────────────────────────────────────
  if (category === "security" && metric === "intrusion" && value === 1) {
    alert = {
      site_id: siteId, type: "intrusion", severity: "high",
      message: `Intrusion/unauthorized access detected`,
    };
  }

  // ── Generator runtime (predictive maintenance) ─────────────────────────────
  if (category === "fuel" && metric === "generator_runtime" && value > 200) {
    alert = {
      site_id: siteId, type: "maintenance_due", severity: "medium",
      message: `Generator runtime ${value.toFixed(0)}h — service recommended (threshold: 200h)`,
    };
  }

  if (!alert) return;

  const key = FLOOD_TYPES.has(alert.type) ? `${baseKey}:${alert.severity}` : baseKey;
  if (recentAlerts.has(key) && now - recentAlerts.get(key) < cooldown) return;
  recentAlerts.set(key, now);

  await raiseAlert(io, alert);
}

// Persist, broadcast and email an alert. Shared by threshold checks and the
// weather monitor so both paths behave identically.
async function raiseAlert(io, alert) {
  try {
    const { data, error } = await db
      .from("alerts")
      .insert([alert])
      .select()
      .single();

    if (error) {
      console.error("Alert insert error:", error.message);
      return null;
    }

    console.log(`🚨 [${alert.site_id}] ${alert.severity.toUpperCase()} alert: ${alert.message}`);
    if (io) {
      emitToSite(io, alert.site_id, "alert", data);
    }
    sendAlertEmail(data);
    return data;
  } catch (err) {
    console.error("Alert error:", err.message);
    return null;
  }
}

module.exports = { checkThresholds, raiseAlert };
