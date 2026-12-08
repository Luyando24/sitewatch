/**
 * Shared screen loaders. The HTTP handlers and the aggregate screen endpoints
 * both read through these so a cached payload and a direct endpoint always
 * return the same shape.
 */
const db = require("./db");
const cache = require("./cache");
const rbac = require("./lib/rbac");
const { assessFlood, trendFrom } = require("./lib/flood");
const { forecastsForSites } = require("./lib/weather");

// Apply the caller's reading-category scope to a Supabase filter. Returns the
// query unchanged for roles that may see every category.
function scopeAlertTypes(query, auth) {
  const types = rbac.alertTypesFor(auth);
  if (!types) return query;
  return query.in("type", types.length ? types : ["__none__"]);
}

function filterLatestByCategory(rows, auth) {
  if (!Array.isArray(rows) || rbac.hasAllCategories(auth)) return rows;
  return rows.filter((row) => auth?.categories?.includes(row.category));
}

async function loadSites(auth) {
  let query = db
    .from("sites")
    .select("*, owner:organizations!owner_org_id(name, type)")
    .order("id");
  if (auth.siteIds !== null) {
    if (auth.siteIds.length === 0) return [];
    query = query.in("id", auth.siteIds);
  }

  const { data: sites, error } = await query;
  if (error) throw new Error(error.message);

  const alertQuery = scopeAlertTypes(
    db
      .from("alerts")
      .select("site_id")
      .is("resolved_at", null)
      .eq("acknowledged", false),
    auth
  );
  const { data: alertCounts } = await alertQuery;

  const counts = {};
  (alertCounts || []).forEach((a) => {
    counts[a.site_id] = (counts[a.site_id] || 0) + 1;
  });

  return (sites || []).map((s) => ({
    ...s,
    active_alerts: counts[s.id] || 0,
  }));
}

async function loadExecutive(auth, prefetchedSites) {
  const sites = prefetchedSites || (await loadSites(auth));
  const includeRevenue = auth.capabilities?.viewRevenue !== false;

  const alertsQuery = scopeAlertTypes(
    db
      .from("alerts")
      .select("severity")
      .is("resolved_at", null)
      .eq("acknowledged", false),
    auth
  );
  if (auth.siteIds !== null) {
    alertsQuery.in("site_id", auth.siteIds.length ? auth.siteIds : ["__none__"]);
  }

  let tenantsQuery = null;
  if (includeRevenue) {
    tenantsQuery = db.from("tenants").select("site_id, monthly_revenue").eq("active", true);
    if (auth.orgType === "isp") {
      tenantsQuery = auth.orgId
        ? tenantsQuery.eq("tenant_org_id", auth.orgId)
        : tenantsQuery.eq("tenant_org_id", "__none__");
    } else if (auth.siteIds !== null) {
      tenantsQuery = tenantsQuery.in("site_id", auth.siteIds.length ? auth.siteIds : ["__none__"]);
    }
  }

  const [{ data: alerts }, { data: tenants } = {}] = await Promise.all([
    alertsQuery,
    tenantsQuery || Promise.resolve({ data: [] }),
  ]);

  const upCount = sites.filter((s) => s.status === "up").length;
  const downCount = sites.filter((s) => s.status === "down").length;
  const degradedCount = sites.filter((s) => s.status === "degraded").length;
  const totalRevenue = (tenants || []).reduce((sum, t) => sum + (t.monthly_revenue || 0), 0);

  return {
    total_sites: sites.length,
    sites_up: upCount,
    sites_down: downCount,
    sites_degraded: degradedCount,
    overall_uptime_pct: +((upCount / Math.max(sites.length, 1)) * 100).toFixed(1),
    active_alerts: (alerts || []).length,
    critical_alerts: (alerts || []).filter((a) => a.severity === "critical").length,
    total_tenants: includeRevenue ? (tenants || []).length : null,
    monthly_revenue: includeRevenue ? totalRevenue : null,
  };
}

async function loadAlerts(auth, filters = {}) {
  const { site_id, severity, type, active, limit = 100 } = filters;

  let query = scopeAlertTypes(
    db
      .from("alerts")
      .select("*")
      .order("triggered_at", { ascending: false })
      .limit(parseInt(limit, 10)),
    auth
  );

  if (auth.siteIds !== null) {
    if (auth.siteIds.length === 0) return [];
    query = query.in("site_id", auth.siteIds);
  }
  if (site_id) query = query.eq("site_id", site_id);
  if (severity) query = query.eq("severity", severity);
  if (type) query = query.eq("type", type);
  if (active === "true" || active === true) query = query.is("resolved_at", null);

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

async function loadLatest(siteId) {
  const { data, error } = await db
    .from("readings")
    .select("category, metric, value, unit, timestamp")
    .eq("site_id", siteId)
    .order("timestamp", { ascending: false })
    .limit(300);
  if (error) throw new Error(error.message);

  const latest = {};
  (data || []).forEach((r) => {
    const key = `${r.category}:${r.metric}`;
    if (!latest[key]) latest[key] = r;
  });
  return Object.values(latest);
}

// Flood assessment for the caller's scope, or for a single tower.
async function loadFloodRisk(auth, siteId = null) {
  let siteQuery = db.from("sites").select("id, name, latitude, longitude").order("id");
  if (siteId) {
    siteQuery = siteQuery.eq("id", siteId);
  } else if (auth.siteIds !== null) {
    if (auth.siteIds.length === 0) return [];
    siteQuery = siteQuery.in("id", auth.siteIds);
  }

  const { data: sites, error: sitesError } = await siteQuery;
  if (sitesError) throw new Error(sitesError.message);
  if (!sites?.length) return [];

  const { data, error } = await db
    .from("readings")
    .select("site_id, metric, value, timestamp")
    .eq("category", "environment")
    .in("metric", ["rainfall", "water_level"])
    .in("site_id", sites.map((s) => s.id))
    .order("timestamp", { ascending: false })
    .limit(sites.length * 60);
  if (error) throw new Error(error.message);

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
  return rows;
}

function alertKey(auth, filters) {
  const variant = Object.keys(filters)
    .sort()
    .map((key) => `${key}=${filters[key]}`)
    .join(",");
  return `alerts|${cache.scopeKey(auth)}|${variant}`;
}

// Every panel the Overview screen renders, assembled from the same cached
// sub-payloads the individual endpoints serve.
async function loadOverview(auth) {
  const scope = cache.scopeKey(auth);
  // Sites first so executive reuses the same rows instead of re-reading them.
  const sites = await cache.cached(`sites|${scope}`, () => loadSites(auth));
  const canSeeEnvironment = rbac.hasModule(auth, "environment");
  const [executive, alerts, flood] = await Promise.all([
    cache.cached(`exec|${scope}`, () => loadExecutive(auth, sites.value)),
    cache.cached(alertKey(auth, { active: true, limit: 8 }), () =>
      loadAlerts(auth, { active: true, limit: 8 })
    ),
    canSeeEnvironment
      ? cache.cached(`flood|${scope}`, () => loadFloodRisk(auth))
      : Promise.resolve({ value: [] }),
  ]);

  return {
    executive: executive.value,
    sites: sites.value,
    alerts: alerts.value,
    flood_risk: flood.value,
  };
}

async function loadEnvironment(auth, siteId) {
  const series = (metric) =>
    db
      .from("readings")
      .select("value,timestamp")
      .eq("site_id", siteId)
      .eq("category", "environment")
      .eq("metric", metric)
      .order("timestamp", { ascending: false })
      .limit(50);

  const [temperature, humidity, waterLevel, latest, alerts] = await Promise.all([
    series("temperature"),
    series("humidity"),
    series("water_level"),
    cache.cached(`latest|site:${siteId}`, () => loadLatest(siteId)),
    cache.cached(alertKey(auth, { limit: 40 }), () => loadAlerts(auth, { limit: 40 })),
  ]);

  const flood = await loadFloodRisk(auth, siteId);

  return {
    site_id: siteId,
    readings: {
      temperature: temperature.data || [],
      humidity: humidity.data || [],
      water_level: waterLevel.data || [],
    },
    latest: filterLatestByCategory(latest.value, auth),
    alerts: alerts.value,
    flood: flood[0] || null,
  };
}

module.exports = {
  loadSites,
  loadExecutive,
  loadAlerts,
  loadLatest,
  loadFloodRisk,
  loadOverview,
  loadEnvironment,
  filterLatestByCategory,
  alertKey,
};
