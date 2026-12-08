/**
 * Alert threshold logic — runs every time a reading is persisted.
 * Emits alerts via the io socket for immediate frontend notification.
 */
const db = require("./db");
const { emitToSiteCategory, ALL_SITES_ROOM } = require("./broadcast");
const { sendAlertEmail } = require("./notifications");
const { alertGroup } = require("./lib/alert-groups");

const round1 = (v) => Math.round(Number(v) * 10) / 10;

// Track recently fired alerts to avoid flooding
const recentAlerts = new Map(); // key: `${siteId}:${type}` → last timestamp

// Flood alerts dedupe per severity so a rising water level can escalate
// (watch → warning → critical) without waiting out a single cooldown.
const FLOOD_TYPES = new Set(["flooding", "flood_watch"]);

// The source of the most recent power reading, or null if the tower has not
// reported one yet.
async function latestPowerSource(siteId) {
  const { data } = await db
    .from("readings")
    .select("value")
    .eq("site_id", siteId)
    .eq("category", "power")
    .eq("metric", "power_source")
    .order("timestamp", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? Number(data.value) : null;
}

async function checkThresholds(io, siteId, category, metric, value) {
  const baseKey = `${siteId}:${category}:${metric}`;
  const now = Date.now();
  const cooldown = 5 * 60 * 1000; // 5-minute cooldown per alert type

  const alerts = [];

  // ── Power ──────────────────────────────────────────────────────────────────
  if (category === "power" && metric === "grid_voltage" && value === 0) {
    // Grid voltage is 0 → outage handled by power_source, skip
  }

  // ── Fuel ───────────────────────────────────────────────────────────────────
  if (category === "fuel" && metric === "diesel_level") {
    if (value < 10) {
      alerts.push({
        site_id: siteId, type: "low_fuel", severity: "critical",
        message: `Diesel level critically low at ${round1(value)}% — immediate refuel required`,
      });
      // A tank this low cannot carry the site through a mains failure, so while
      // the generator is the live source the outage is raised as well.
      if ((await latestPowerSource(siteId)) === 3) {
        alerts.push({
          site_id: siteId,
          type: "power_outage",
          severity: "critical",
          message: `Generator diesel critically low at ${round1(value)}% — power outage imminent, refuel immediately`,
        });
      }
    } else if (value < 20) {
      alerts.push({
        site_id: siteId, type: "low_fuel", severity: "high",
        message: `Diesel level low at ${round1(value)}% — schedule refuel`,
      });
    }
  }

  // Fuel theft detection: rapid drop flag (set from mqtt.js)
  if (category === "fuel" && metric === "theft_anomaly" && value === 1) {
    alerts.push({
      site_id: siteId, type: "fuel_theft", severity: "critical",
      message: `Fuel theft anomaly detected — diesel dropped faster than expected burn rate`,
    });
  }

  // ── Environment ────────────────────────────────────────────────────────────
  if (category === "environment" && metric === "temperature") {
    if (value > 50) {
      alerts.push({
        site_id: siteId, type: "high_temperature", severity: "critical",
        message: `Critical temperature ${round1(value)}°C — equipment at risk`,
      });
    } else if (value > 45) {
      alerts.push({
        site_id: siteId, type: "high_temperature", severity: "high",
        message: `High temperature ${round1(value)}°C at site`,
      });
    }
  }

  if (category === "environment" && metric === "smoke" && value > 40) {
    alerts.push({
      site_id: siteId, type: "fire_smoke", severity: "critical",
      message: `Smoke/fire alert — smoke level ${round1(value)} ppm`,
    });
  }

  if (category === "environment" && metric === "equipment_fault" && value === 1) {
    alerts.push({
      site_id: siteId, type: "equipment_fault", severity: "medium",
      message: `Equipment fault reported at site`,
    });
  }

  // Flooding: standing water is the direct hazard, rainfall is the lead signal.
  if (category === "environment" && metric === "water_level") {
    if (value >= 30) {
      alerts.push({
        site_id: siteId, type: "flooding", severity: "critical",
        message: `Flooding at site — water level ${round1(value)} cm; power cabinets and backhaul at risk`,
      });
    } else if (value >= 15) {
      alerts.push({
        site_id: siteId, type: "flooding", severity: "high",
        message: `Flood water rising — ${round1(value)} cm around site equipment`,
      });
    } else if (value >= 5) {
      alerts.push({
        site_id: siteId, type: "flooding", severity: "medium",
        message: `Flood watch — water level ${round1(value)} cm at site`,
      });
    }
  }

  if (category === "environment" && metric === "rainfall" && value >= 20) {
    const torrential = value >= 40;
    alerts.push({
      site_id: siteId,
      type: "flood_watch",
      severity: torrential ? "high" : "medium",
      message: torrential
        ? `Torrential rainfall ${round1(value)} mm/h — flooding likely; backhaul and grid power at risk`
        : `Heavy rainfall ${round1(value)} mm/h — monitor flood risk around the site`,
    });
  }

  // ── Security ───────────────────────────────────────────────────────────────
  if (category === "security" && metric === "intrusion" && value === 1) {
    alerts.push({
      site_id: siteId, type: "intrusion", severity: "high",
      message: `Intrusion/unauthorized access detected`,
    });
  }

  // ── Generator runtime (predictive maintenance) ─────────────────────────────
  if (category === "fuel" && metric === "generator_runtime" && value > 200) {
    alerts.push({
      site_id: siteId, type: "maintenance_due", severity: "medium",
      message: `Generator runtime ${value.toFixed(0)}h — service recommended (threshold: 200h)`,
    });
  }

  for (const alert of alerts) {
    const key = FLOOD_TYPES.has(alert.type)
      ? `${baseKey}:${alert.type}:${alert.severity}`
      : `${baseKey}:${alert.type}`;
    if (recentAlerts.has(key) && now - recentAlerts.get(key) < cooldown) continue;
    recentAlerts.set(key, now);

    await raiseAlert(io, alert);
  }
}

// Who hears about an alert: the tower owner and every ISP with an active
// tenancy, using each organization's routed addresses. `platformOwned` says
// whether the tower belongs to the platform organization — only then does the
// platform owner (super admin room and global ALERT_EMAIL_TO list) hear it.
async function alertAudience(siteId, type) {
  const [{ data: site }, { data: tenancies }] = await Promise.all([
    db
      .from("sites")
      .select("owner_org_id, owner:organizations!owner_org_id(type)")
      .eq("id", siteId)
      .maybeSingle(),
    db.from("tenants").select("tenant_org_id").eq("site_id", siteId).eq("active", true),
  ]);

  const platformOwned = site?.owner?.type === "platform";
  const group = alertGroup(type);
  if (!group) return { emails: [], platformOwned };

  const orgIds = [...new Set([
    site?.owner_org_id,
    ...(tenancies || []).map((t) => t.tenant_org_id),
  ].filter(Boolean))];
  if (!orgIds.length) return { emails: [], platformOwned };

  const { data: orgs, error } = await db
    .from("organizations")
    .select("id, alert_emails")
    .in("id", orgIds);
  if (error) return { emails: [], platformOwned }; // alert_emails column not provisioned yet

  const emails = [];
  (orgs || []).forEach((org) => {
    const list = org.alert_emails?.[group];
    if (Array.isArray(list)) emails.push(...list);
  });
  return { emails, platformOwned };
}

// Persist, broadcast and email an alert raised by a threshold check.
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
      const group = alertGroup(alert.type);
      const category = group === "weather" ? "environment" : group;
      if (category) emitToSiteCategory(io, alert.site_id, category, "alert", data, { platformRoom: false });
    }
    alertAudience(alert.site_id, alert.type)
      .then((audience) => {
        // The platform owner hears tenant-tower alerts only when the tower is
        // owned by the platform organization.
        if (io && audience.platformOwned) io.to(ALL_SITES_ROOM).emit("alert", data);
        return sendAlertEmail(data, audience.emails, { includeGlobal: audience.platformOwned });
      })
      .catch((err) => console.error("Alert recipients error:", err.message));
    return data;
  } catch (err) {
    console.error("Alert error:", err.message);
    return null;
  }
}

module.exports = { checkThresholds, raiseAlert };
