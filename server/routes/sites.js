const express = require("express");
const db = require("../db");
const cache = require("../cache");
const screens = require("../screens");
const { requireAuth, canAccessSite, platformOrgId } = require("../auth");
const rbac = require("../lib/rbac");
const router = express.Router();

const TOWER_TYPES = ["macro", "micro", "small", "rooftop", "pole"];
const SITE_STATUSES = ["up", "down", "degraded"];
const POWER_SOURCES = ["grid", "solar", "generator"];
const SENSORS = [
  "grid_voltage",
  "diesel_level",
  "generator_runtime",
  "temperature",
  "humidity",
  "rainfall",
  "water_level",
  "smoke",
  "door_open",
  "motion",
  "intrusion",
];

const cleanText = (value) => (typeof value === "string" ? value.trim() : "");

// A fresh copy each time: every tower starts fully configured, and no caller
// can mutate the shared baseline through a returned reference.
function defaultConfig() {
  return { power_sources: [...POWER_SOURCES], sensors: [...SENSORS] };
}

// Merges a partial configuration over the defaults (or over an existing
// config) so a tower always ends up with every key present.
function normalizeConfig(input, base) {
  const config = {
    power_sources: [...(base?.power_sources || POWER_SOURCES)],
    sensors: [...(base?.sensors || SENSORS)],
  };
  if (input === undefined || input === null) return { value: config };
  if (typeof input !== "object" || Array.isArray(input)) {
    return { error: "Configuration must be an object" };
  }

  if (input.power_sources !== undefined) {
    if (!Array.isArray(input.power_sources)) {
      return { error: "Power sources must be a list" };
    }
    const list = [...new Set(input.power_sources.map((s) => cleanText(s).toLowerCase()))];
    const unknown = list.filter((s) => !POWER_SOURCES.includes(s));
    if (unknown.length) {
      return { error: `Unknown power source: ${unknown.join(", ")}` };
    }
    if (list.length === 0) {
      return { error: "A tower needs at least one power source" };
    }
    config.power_sources = list;
  }

  if (input.sensors !== undefined) {
    if (!Array.isArray(input.sensors)) {
      return { error: "Sensors must be a list" };
    }
    const list = [...new Set(input.sensors.map((s) => cleanText(s).toLowerCase()))];
    const unknown = list.filter((s) => !SENSORS.includes(s));
    if (unknown.length) {
      return { error: `Unknown sensor: ${unknown.join(", ")}` };
    }
    config.sensors = list;
  }

  return { value: config };
}

function coordinate(value, min, max, label) {
  if (value === undefined || value === null || value === "") return { value: null };
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) {
    return { error: `${label} must be a number between ${min} and ${max}` };
  }
  return { value: n };
}

function validateSiteInput(body, { requireName, baseConfig }) {
  const values = {};

  if (requireName || body.name !== undefined) {
    const name = cleanText(body.name);
    if (name.length < 2 || name.length > 80) {
      return { error: "Name must be 2 to 80 characters" };
    }
    values.name = name;
  }

  if (body.latitude !== undefined) {
    const lat = coordinate(body.latitude, -90, 90, "Latitude");
    if (lat.error) return lat;
    values.latitude = lat.value;
  }

  if (body.longitude !== undefined) {
    const lon = coordinate(body.longitude, -180, 180, "Longitude");
    if (lon.error) return lon;
    values.longitude = lon.value;
  }

  if (body.tower_type !== undefined) {
    const type = cleanText(body.tower_type).toLowerCase();
    if (!TOWER_TYPES.includes(type)) {
      return { error: `Tower type must be one of ${TOWER_TYPES.join(", ")}` };
    }
    values.tower_type = type;
  }

  if (body.address !== undefined) {
    const address = cleanText(body.address);
    if (address.length > 200) {
      return { error: "Address must be 200 characters or fewer" };
    }
    values.address = address || null;
  }

  if (body.capacity !== undefined) {
    const capacity = Number(body.capacity);
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 200) {
      return { error: "Capacity must be a whole number between 1 and 200" };
    }
    values.capacity = capacity;
  }

  if (body.status !== undefined) {
    const status = cleanText(body.status).toLowerCase();
    if (!SITE_STATUSES.includes(status)) {
      return { error: `Status must be one of ${SITE_STATUSES.join(", ")}` };
    }
    values.status = status;
  }

  if (body.config !== undefined) {
    const config = normalizeConfig(body.config, baseConfig);
    if (config.error) return config;
    values.config = config.value;
  }

  return { values };
}

async function generateSiteId() {
  const { data } = await db.from("sites").select("id").like("id", "TWR-%");
  let max = 0;
  (data || []).forEach(({ id }) => {
    const n = parseInt(id.slice(4), 10);
    if (Number.isFinite(n) && n > max) max = n;
  });
  return `TWR-${String(max + 1).padStart(3, "0")}`;
}

async function orgExists(orgId) {
  const { data } = await db.from("organizations").select("id").eq("id", orgId).maybeSingle();
  return Boolean(data);
}

const siteWithOwner = "*, owner:organizations!owner_org_id(name, type)";

// POST /api/sites — register a tower. Roles with the manageSites capability may
// create one; ownership is forced to the caller's organization except for
// platform admins, who choose.
router.post("/", requireAuth, async (req, res) => {
  try {
    if (!req.auth.capabilities?.manageSites) {
      return res.status(403).json({ error: "Your role cannot register towers" });
    }
    const body = req.body || {};
    const parsed = validateSiteInput(body, { requireName: true });
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const adminLike = req.auth.isAdmin || req.auth.role === "operator";
    let ownerOrgId = null;
    if (adminLike) {
      const requested = cleanText(body.owner_org_id);
      if (requested) {
        if (!(await orgExists(requested))) {
          return res.status(400).json({ error: "Owner organization not found" });
        }
        ownerOrgId = requested;
      } else {
        // Keep the new tower inside the caller's own scope; an unowned tower
        // would be invisible to every organization.
        ownerOrgId = req.auth.orgId || (await platformOrgId());
      }
    } else if (req.auth.orgId) {
      ownerOrgId = req.auth.orgId;
    }

    let siteId = cleanText(body.id).toUpperCase();
    if (siteId) {
      if (!/^[A-Z0-9][A-Z0-9-]{2,19}$/.test(siteId)) {
        return res.status(400).json({ error: "Site ID may use letters, numbers and dashes (3 to 20 characters)" });
      }
    } else {
      siteId = await generateSiteId();
    }

    const { data: site, error } = await db
      .from("sites")
      .insert({
        id: siteId,
        name: parsed.values.name,
        address: parsed.values.address ?? null,
        latitude: parsed.values.latitude ?? null,
        longitude: parsed.values.longitude ?? null,
        tower_type: parsed.values.tower_type || "macro",
        capacity: parsed.values.capacity ?? 4,
        status: parsed.values.status || "up",
        config: parsed.values.config || defaultConfig(),
        owner_org_id: ownerOrgId,
      })
      .select(siteWithOwner)
      .single();

    if (error) {
      if (error.code === "23505") {
        return res.status(409).json({ error: `Site ${siteId} already exists` });
      }
      return res.status(500).json({ error: error.message });
    }

    // ISPs see towers through tenancies, so link their org to the new tower
    // or it would disappear from their own list right after creating it.
    const ispLike = req.auth.role === "isp" || (req.auth.role === "org_admin" && req.auth.orgType === "isp");
    if (ispLike && req.auth.orgId) {
      const { data: org } = await db
        .from("organizations")
        .select("name")
        .eq("id", req.auth.orgId)
        .maybeSingle();
      await db.from("tenants").insert([{
        site_id: siteId,
        tenant_name: org?.name || req.auth.email || "New tenancy",
        tenant_org_id: req.auth.orgId,
        monthly_revenue: 0,
        active: true,
      }]);
    }

    cache.invalidateAfterSiteChange(site.id);
    res.status(201).json(site);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/sites/:id — edit a tower the caller can see. Ownership changes
// are reserved for platform admins.
router.patch("/:id", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!canAccessSite(req.auth, id)) return res.status(403).json({ error: "Forbidden" });
    if (!req.auth.capabilities?.manageSites) {
      return res.status(403).json({ error: "Your role cannot edit towers" });
    }

    const body = req.body || {};

    // A configuration patch may be partial; merge it over the tower's current
    // configuration rather than resetting unspecified keys to defaults.
    let baseConfig = null;
    if (body.config !== undefined) {
      const { data: current, error: currentError } = await db
        .from("sites")
        .select("config")
        .eq("id", id)
        .maybeSingle();
      if (currentError) return res.status(500).json({ error: currentError.message });
      if (!current) return res.status(404).json({ error: "Site not found" });
      baseConfig = current.config || null;
    }

    const parsed = validateSiteInput(body, { requireName: false, baseConfig });
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const updates = { ...parsed.values };

    if (body.owner_org_id !== undefined) {
      if (!(req.auth.isAdmin || req.auth.role === "operator")) {
        return res.status(403).json({ error: "Only platform admins can change tower ownership" });
      }
      const requested = cleanText(body.owner_org_id);
      if (requested && !(await orgExists(requested))) {
        return res.status(400).json({ error: "Owner organization not found" });
      }
      // Clearing ownership would hide the tower from every organization, so
      // fall back to the caller's own organization.
      updates.owner_org_id = requested || req.auth.orgId || (await platformOrgId());
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ error: "No changes supplied" });
    }

    const { data: site, error } = await db
      .from("sites")
      .update(updates)
      .eq("id", id)
      .select(siteWithOwner)
      .single();

    if (error) {
      if (error.code === "PGRST116") return res.status(404).json({ error: "Site not found" });
      return res.status(500).json({ error: error.message });
    }

    cache.invalidateAfterSiteChange(id);
    res.json(site);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/sites — list sites the caller may see, with active alert counts
router.get("/", requireAuth, async (req, res) => {
  try {
    if (req.auth.siteIds !== null && req.auth.siteIds.length === 0) return res.json([]);
    const key = `sites|${cache.scopeKey(req.auth)}`;
    if (["1", "true", "yes"].includes(String(req.query.fresh || "").toLowerCase())) {
      cache.invalidate(key);
    }
    const result = await cache.cached(key, () => screens.loadSites(req.auth));
    cache.timing(res, result);
    res.json(result.value);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/sites/:id — single site with latest readings snapshot
router.get("/:id", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!canAccessSite(req.auth, id)) return res.status(403).json({ error: "Forbidden" });

    const { data: site, error } = await db
      .from("sites")
      .select("*, owner:organizations!owner_org_id(name, type)")
      .eq("id", id)
      .single();
    if (error || !site) return res.status(404).json({ error: "Site not found" });

    // Latest reading per metric
    const { data: readings } = await db
      .from("readings")
      .select("category, metric, value, unit, timestamp")
      .eq("site_id", id)
      .order("timestamp", { ascending: false })
      .limit(200);

    // Build snapshot object: latest value per category/metric. Roles scoped to
    // some reading categories never receive the others, even here.
    const snapshot = {};
    const categoryScoped = !rbac.hasAllCategories(req.auth);
    (readings || []).forEach((r) => {
      if (categoryScoped && !req.auth.categories.includes(r.category)) return;
      const catKey = r.category;
      if (!snapshot[catKey]) snapshot[catKey] = {};
      if (!snapshot[catKey][r.metric]) {
        snapshot[catKey][r.metric] = { value: r.value, unit: r.unit, timestamp: r.timestamp };
      }
    });

    const { data: slaTarget } = await db
      .from("sla_targets")
      .select("target_uptime_pct")
      .eq("site_id", id)
      .single();

    res.json({ ...site, snapshot, sla_target: slaTarget?.target_uptime_pct || 99.5 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/sites/:id/uptime — uptime history
router.get("/:id/uptime", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!canAccessSite(req.auth, id)) return res.status(403).json({ error: "Forbidden" });
    const { days = 7 } = req.query;
    const since = new Date(Date.now() - days * 86400000).toISOString();

    const { data } = await db
      .from("readings")
      .select("value, timestamp")
      .eq("site_id", id)
      .eq("category", "power")
      .eq("metric", "power_source")
      .gte("timestamp", since)
      .order("timestamp", { ascending: true });

    // Calculate uptime % per day
    const byDay = {};
    (data || []).forEach((r) => {
      const day = r.timestamp.slice(0, 10);
      if (!byDay[day]) byDay[day] = { up: 0, total: 0 };
      byDay[day].total++;
      if (r.value > 0) byDay[day].up++;
    });

    const history = Object.entries(byDay).map(([date, d]) => ({
      date,
      uptime: d.total > 0 ? +((d.up / d.total) * 100).toFixed(2) : 100,
    }));

    // Overall uptime
    const total = (data || []).length;
    const up = (data || []).filter((r) => r.value > 0).length;
    const overall = total > 0 ? +((up / total) * 100).toFixed(2) : 100;

    const { data: sla } = await db
      .from("sla_targets")
      .select("target_uptime_pct")
      .eq("site_id", id)
      .single();

    res.json({ history, overall, sla_target: sla?.target_uptime_pct || 99.5, compliant: overall >= (sla?.target_uptime_pct || 99.5) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/sites/:id — decommission a tower. Readings, alerts, tenancies,
// SLA targets and device credentials cascade with the row.
router.delete("/:id", requireAuth, async (req, res) => {
  try {
    if (req.auth.role !== "super_admin") {
      return res.status(403).json({ error: "Only the platform owner can delete a tower" });
    }
    const { id } = req.params;

    const { data: site, error: readError } = await db
      .from("sites")
      .select("id, name")
      .eq("id", id)
      .maybeSingle();
    if (readError) return res.status(500).json({ error: readError.message });
    if (!site) return res.status(404).json({ error: "Tower not found" });

    const { error } = await db.from("sites").delete().eq("id", id);
    if (error) return res.status(500).json({ error: error.message });

    const io = req.app.get("io");
    if (io) io.emit("site_deleted", { siteId: id });

    cache.invalidateAfterSiteChange(id);
    res.json({ success: true, id, name: site.name });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
