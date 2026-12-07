/**
 * Predictive maintenance engine.
 *
 * Turns tower telemetry into maintenance assessments: generator service
 * projections, fuel burn-down, thermal stress, grid failover frequency and
 * equipment faults. Each assessment keeps the original service-flag fields
 * (`needs_service`, `urgent`, `generator_runtime_h`, `message`) so existing
 * screens keep working, and adds signals, projections and an action plan.
 *
 * Plans are deterministic by default. When Groq is configured, the top flagged
 * towers are sent as a batch with strict JSON instructions; when Exa is
 * configured, each tower's leading signal pulls reference guidance. Both are
 * optional — the engine degrades to computed plans without either key.
 */
const db = require("./db");
const llm = require("./assistant/llm");
const exa = require("./assistant/exa");

const DAY_MS = 24 * 60 * 60 * 1000;
const SERVICE_INTERVAL_H = Math.max(50, Number(process.env.GENERATOR_SERVICE_INTERVAL_H || 250));
const SERVICE_WARN_H = Math.round(SERVICE_INTERVAL_H * 0.8);
const REPORT_TTL_MS = 30 * 1000;
const AI_CACHE_TTL_MS = 30 * 60 * 1000;
const AI_CACHE_MAX = 50;
const MAX_AI_SITES = 6;
const MAX_EXA_SITES = 3;

const MAINTENANCE_ALERT_TYPES = [
  "maintenance_due",
  "high_temperature",
  "equipment_fault",
  "fuel_theft",
  "low_fuel",
];

const POWER_LABELS = { 1: "grid", 2: "solar", 3: "generator" };

const PART_BY_SIGNAL = {
  generator: "generator (oil, filters, coolant)",
  fuel: "fuel system and refuelling",
  thermal: "cooling and enclosure ventilation",
  power_path: "grid feed and transfer switch",
  equipment_fault: "controller and site equipment",
};

const QUERY_BY_SIGNAL = {
  generator:
    "telecom tower diesel generator preventive maintenance service interval oil filter replacement best practice",
  fuel:
    "telecom tower diesel fuel management refuelling schedule theft prevention best practice",
  thermal:
    "telecom equipment shelter cooling high temperature preventive maintenance best practice",
  power_path:
    "telecom site grid instability automatic transfer switch generator failover maintenance",
  equipment_fault:
    "telecom tower equipment fault diagnostics preventive maintenance controller",
};

const reportCache = new Map();
const aiCache = new Map();

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const round = (value, digits = 1) => Number(num(value).toFixed(digits));
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);
const maxValue = (values) => (values.length ? Math.max(...values) : null);
const minutesSince = (iso) => {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? Math.max(0, Math.round((Date.now() - t) / 60000)) : null;
};
const fmtHours = (hours) => {
  if (hours === null) return null;
  if (hours < 1) return "under 1 h";
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} days`;
};

function scopeKey(auth) {
  return auth.siteIds === null ? "all" : auth.siteIds.slice().sort().join(",");
}

async function loadSites(auth) {
  let query = db.from("sites").select("id,name,status").order("id");
  if (auth.siteIds !== null) {
    if (!auth.siteIds.length) return [];
    query = query.in("id", auth.siteIds);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data || [];
}

async function pullSeries(siteId, category, metric, limit) {
  const { data } = await db
    .from("readings")
    .select("value,timestamp")
    .eq("site_id", siteId)
    .eq("category", category)
    .eq("metric", metric)
    .order("timestamp", { ascending: false })
    .limit(limit);
  return (data || []).reverse();
}

async function loadSnapshot(siteId) {
  const { data } = await db
    .from("readings")
    .select("category,metric,value,unit,timestamp")
    .eq("site_id", siteId)
    .order("timestamp", { ascending: false })
    .limit(400);
  return data || [];
}

async function loadMaintenanceAlerts(sites) {
  const ids = sites.map((site) => site.id);
  if (!ids.length) return [];
  const since = new Date(Date.now() - 30 * DAY_MS).toISOString();
  const { data } = await db
    .from("alerts")
    .select("site_id,type,severity,message,triggered_at,resolved_at")
    .in("site_id", ids)
    .in("type", MAINTENANCE_ALERT_TYPES)
    .gte("triggered_at", since)
    .order("triggered_at", { ascending: false })
    .limit(1000);
  return data || [];
}

function latestByMetric(rows) {
  const latest = {};
  for (const row of rows) {
    const key = `${row.category}:${row.metric}`;
    if (!latest[key]) latest[key] = row;
  }
  return latest;
}

function runtimeTrend(series) {
  const points = series.filter((row) => Number.isFinite(Number(row.value)));
  if (!points.length) return { runtime: null, growthPerHour: 0, growthPerDay: null, points: 0 };
  const last = points[points.length - 1];
  const first = points[0];
  const spanH = (new Date(last.timestamp) - new Date(first.timestamp)) / 3600000;
  let growthPerHour = spanH >= 6 ? (num(last.value) - num(first.value)) / spanH : 0;
  // A falling counter means a service reset or corrected entry, not negative wear.
  if (!(growthPerHour > 0)) growthPerHour = 0;
  growthPerHour = Math.min(growthPerHour, 1);
  return {
    runtime: num(last.value),
    growthPerHour,
    growthPerDay: growthPerHour ? round(growthPerHour * 24, 1) : null,
    points: points.length,
  };
}

function depletionPerHour(series) {
  // Median of per-step drop rates ignores theft jumps and refuels.
  const rates = [];
  for (let i = 1; i < series.length; i++) {
    const delta = num(series[i - 1].value) - num(series[i].value);
    const dt = (new Date(series[i].timestamp) - new Date(series[i - 1].timestamp)) / 3600000;
    if (!(dt > 15 / 3600) || dt > 2) continue;
    if (delta > 2 || delta <= 0) continue;
    rates.push(delta / dt);
  }
  if (!rates.length) return 0;
  rates.sort((a, b) => a - b);
  return rates[Math.floor(rates.length / 2)];
}

function generatorFailovers(series, windowMs) {
  const since = Date.now() - windowMs;
  let previous = null;
  let count = 0;
  let samples = 0;
  let generatorSamples = 0;
  for (const row of series) {
    const value = Math.round(num(row.value));
    samples += 1;
    if (value === 3) generatorSamples += 1;
    if (previous !== null && value === 3 && previous !== 3) {
      const at = new Date(row.timestamp).getTime();
      if (Number.isFinite(at) && at >= since) count += 1;
    }
    previous = value;
  }
  return {
    failovers: count,
    generatorShare: samples ? generatorSamples / samples : 0,
  };
}

async function collectAllSignals(sites) {
  const results = new Array(sites.length);
  let next = 0;
  const worker = async () => {
    while (next < sites.length) {
      const index = next++;
      results[index] = await collectSignals(sites[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, sites.length) }, worker));
  return results;
}

async function collectSignals(site) {
  const [snapshot, runtimeSeries, dieselSeries, tempSeries, powerSeries, faultSeries] =
    await Promise.all([
      loadSnapshot(site.id),
      pullSeries(site.id, "fuel", "generator_runtime", 500),
      pullSeries(site.id, "fuel", "diesel_level", 400),
      pullSeries(site.id, "environment", "temperature", 500),
      pullSeries(site.id, "power", "power_source", 800),
      pullSeries(site.id, "environment", "equipment_fault", 200),
    ]);

  const latest = latestByMetric(snapshot);
  const value = (category, metric) => {
    const row = latest[`${category}:${metric}`];
    return row ? num(row.value) : null;
  };
  const newest = snapshot.reduce(
    (newestIso, row) => (!newestIso || row.timestamp > newestIso ? row.timestamp : newestIso),
    null
  );
  const freshnessMin = newest ? minutesSince(newest) : null;
  const runtime = runtimeTrend(runtimeSeries);
  const diesel = value("fuel", "diesel_level");
  const dieselDrop = depletionPerHour(dieselSeries);
  const power = value("power", "power_source");
  const failovers = generatorFailovers(powerSeries, 7 * DAY_MS);
  const temps = tempSeries.map((row) => num(row.value));
  const tempNow = value("environment", "temperature");
  const tempMax = maxValue(temps);
  const hotSamples = temps.filter((t) => t >= 45).length;

  return {
    site,
    latest,
    freshnessMin,
    sampleCount: powerSeries.length + tempSeries.length,
    powerSource: power === null ? null : Math.round(power),
    voltage: value("power", "grid_voltage"),
    diesel,
    dieselDropPerHour: dieselDrop,
    runtime: runtime.runtime,
    runtimeGrowthPerDay: runtime.growthPerDay,
    runtimePoints: runtime.points,
    tempNow,
    tempMax,
    temp7dMean: mean(temps) === null ? null : round(mean(temps), 1),
    hotSamples,
    failovers7d: failovers.failovers,
    generatorShare: failovers.generatorShare,
    faultNow: value("environment", "equipment_fault"),
    faultHits: faultSeries.filter((row) => num(row.value) === 1).length,
  };
}

function assessmentConfidence(signals) {
  const fresh = signals.freshnessMin === null ? Infinity : signals.freshnessMin;
  if (fresh <= 20 && signals.sampleCount >= 200) return "high";
  if (fresh <= 180 && signals.sampleCount >= 40) return "medium";
  return "low";
}

function priorityFor(score) {
  if (score >= 65) return "critical";
  if (score >= 45) return "high";
  if (score >= 25) return "medium";
  return "low";
}

function assessSite(signals, alerts) {
  const { site } = signals;
  const items = [];
  const add = (key, label, points, detail, action) => {
    if (points <= 0) return;
    items.push({ key, label, points: Math.round(points), detail, action });
  };

  const runtime = signals.runtime;
  const dueInHours =
    runtime === null
      ? null
      : runtime >= SERVICE_INTERVAL_H
        ? 0
        : signals.runtimeGrowthPerDay && runtime < SERVICE_INTERVAL_H
          ? Math.max(0, (SERVICE_INTERVAL_H - runtime) / (signals.runtimeGrowthPerDay / 24))
          : null;
  const dueAt =
    dueInHours !== null
      ? new Date(Date.now() + dueInHours * 3600000).toISOString()
      : null;

  if (runtime !== null && runtime >= SERVICE_WARN_H) {
    let points = runtime >= SERVICE_INTERVAL_H ? 30 : 18;
    if (runtime >= SERVICE_INTERVAL_H * 1.25) points += 10;
    if ((signals.runtimeGrowthPerDay || 0) >= 12) points += 6;
    if (dueInHours !== null && dueInHours <= 72) points += 6;
    const trend =
      signals.runtimeGrowthPerDay !== null
        ? `, +${round(signals.runtimeGrowthPerDay)} h/day`
        : "";
    const due =
      runtime >= SERVICE_INTERVAL_H
        ? " — service interval reached"
        : dueInHours !== null
          ? ` — about ${fmtHours(dueInHours)} to ${SERVICE_INTERVAL_H} h`
          : "";
    add(
      "generator",
      "Generator service",
      Math.min(40, points),
      `runtime ${round(runtime)} h of a ${SERVICE_INTERVAL_H} h service interval${trend}${due}`,
      runtime >= SERVICE_INTERVAL_H
        ? "Dispatch generator service now: oil, oil filter, fuel filters, coolant and battery check."
        : "Book generator servicing inside the projected window; confirm oil, filters and coolant on site."
    );
  }

  const diesel = signals.diesel;
  const fuelHoursLeft =
    diesel !== null && signals.dieselDropPerHour > 0.05
      ? Math.max(0, diesel / signals.dieselDropPerHour)
      : null;
  if (diesel !== null) {
    let points = diesel < 10 ? 30 : diesel < 20 ? 22 : diesel < 30 ? 10 : 0;
    if (points > 0) {
      if (fuelHoursLeft !== null && fuelHoursLeft < 12) points += 18;
      else if (fuelHoursLeft !== null && fuelHoursLeft < 36) points += 8;
      const burn =
        fuelHoursLeft !== null ? `, roughly ${fmtHours(fuelHoursLeft)} of fuel at the current burn` : "";
      add(
        "fuel",
        "Fuel depletion",
        Math.min(40, points),
        `diesel ${round(diesel)}%${burn}`,
        diesel < 10
          ? "Dispatch a refuel immediately; verify tank level and theft countermeasures on arrival."
          : "Schedule a refuel before the projected empty point and confirm burn rate."
      );
    }
  }

  const tempNow = signals.tempNow;
  const tempPeak = maxValue([tempNow, signals.tempMax].filter((value) => value !== null));
  if (tempPeak !== null && tempPeak >= 40) {
    let points = tempPeak >= 50 ? 30 : tempPeak >= 45 ? 20 : 8;
    if (signals.tempMax !== null && signals.tempMax >= 50) points += 8;
    if (signals.hotSamples >= 3) points += 4;
    const parts = [`peak ${round(tempPeak)}°C`];
    if (signals.tempNow !== null) parts.push(`now ${round(signals.tempNow)}°C`);
    if (signals.temp7dMean !== null) parts.push(`mean ${signals.temp7dMean}°C`);
    add(
      "thermal",
      "Heat stress",
      Math.min(38, points),
      parts.join(", "),
      tempPeak >= 45
        ? "Inspect cooling, ventilation and door seals; treat as a fire risk until temperature is back in range."
        : "Trend enclosure temperature and clear ventilation at the next site visit."
    );
  }

  if (signals.failovers7d >= 4) {
    add(
      "power_path",
      "Grid instability",
      Math.min(18, signals.failovers7d * 3),
      `${signals.failovers7d} generator failovers in 7 days; generator supplied ${round(
        signals.generatorShare * 100,
        0
      )}% of recent samples`,
      "Inspect the grid feed, cabling and transfer switch; verify generator start reliability under load."
    );
  }

  if (signals.faultNow === 1) {
    add(
      "equipment_fault",
      "Active equipment fault",
      18,
      "equipment fault flag is active on the latest reading",
      "Open a fault ticket and inspect the controller logs and affected equipment on site."
    );
  } else if (signals.faultHits >= 3) {
    add(
      "equipment_fault",
      "Repeated equipment faults",
      8,
      `${signals.faultHits} fault readings in the recent window`,
      "Review controller alarm history and plan a diagnostic visit."
    );
  }

  if (!items.length) return null;

  const hardBreach =
    (runtime !== null && runtime >= SERVICE_WARN_H) ||
    (diesel !== null && diesel < 20) ||
    (tempPeak !== null && tempPeak >= 45) ||
    signals.faultNow === 1;
  const score = Math.min(100, items.reduce((sum, item) => sum + item.points, 0));
  if (score < 25 && !hardBreach) return null;

  items.sort((a, b) => b.points - a.points);
  const confidence = assessmentConfidence(signals);
  const priority = priorityFor(score);
  const top = items[0];

  const headlineByKey = {
    generator: runtime >= SERVICE_INTERVAL_H ? "Generator past its service interval" : "Generator service due",
    fuel: diesel !== null && diesel < 10 ? "Diesel critically low" : "Fuel running down",
    thermal: tempPeak >= 50 ? "Enclosure overheating" : "Elevated enclosure heat",
    power_path: "Recurring grid failovers",
    equipment_fault: signals.faultNow === 1 ? "Equipment fault active" : "Repeated equipment faults",
  };
  const headline = `${headlineByKey[top.key] || "Maintenance attention"} at ${site.name || site.id}`;

  const plan = {
    summary: headline,
    actions: [...new Set(items.map((item) => item.action))].slice(0, 3),
    parts: [...new Set(items.map((item) => PART_BY_SIGNAL[item.key]).filter(Boolean))],
    confidence,
    window_hours: priority === "critical" ? 0 : priority === "high" ? 24 : 72,
  };
  if (confidence === "low") {
    plan.actions.push("Confirm the logger feed and latest readings before dispatching a crew.");
  }

  const windowAlerts = alerts.map((alert) => alert.type);
  const alertCounts = windowAlerts.reduce((counts, type) => {
    counts[type] = (counts[type] || 0) + 1;
    return counts;
  }, {});

  return {
    // Legacy service-flag contract.
    site_id: site.id,
    site_name: site.name,
    status: site.status,
    generator_runtime_h: runtime === null ? 0 : round(runtime),
    needs_service: true,
    urgent: priority === "critical" || priority === "high",
    message: `${headline} — ${top.detail}`,

    // Predictive assessment.
    score,
    priority,
    headline,
    confidence,
    signals: items,
    plan,
    references: [],
    ai: { used: false, model: null },
    projections: {
      service_interval_h: SERVICE_INTERVAL_H,
      generator_due_in_h: dueInHours === null ? null : round(dueInHours, 0),
      generator_due_at: dueAt,
      fuel_hours_left: fuelHoursLeft === null ? null : round(fuelHoursLeft, 0),
    },
    observed: {
      power_source: POWER_LABELS[signals.powerSource] || "unknown",
      grid_voltage_v: signals.voltage === null ? null : round(signals.voltage),
      generator_runtime_h: runtime === null ? null : round(runtime),
      generator_growth_h_per_day: signals.runtimeGrowthPerDay,
      diesel_level_pct: diesel === null ? null : round(diesel),
      temperature_c: tempNow === null ? null : round(tempNow),
      temperature_peak_c: signals.tempMax === null ? null : round(signals.tempMax),
      grid_failovers_7d: signals.failovers7d,
      equipment_fault_active: signals.faultNow === 1,
      maintenance_alerts_30d: alertCounts,
      latest_reading_age_min: signals.freshnessMin,
    },
    generated_at: new Date().toISOString(),
  };
}

function sanitizePlan(row) {
  if (!row || typeof row !== "object") return null;
  const summary = typeof row.summary === "string" ? row.summary.trim().slice(0, 260) : "";
  const actions = Array.isArray(row.actions)
    ? row.actions
        .filter((action) => typeof action === "string" && action.trim())
        .map((action) => action.trim().slice(0, 220))
        .slice(0, 4)
    : [];
  const parts = Array.isArray(row.parts)
    ? row.parts
        .filter((part) => typeof part === "string" && part.trim())
        .map((part) => part.trim().slice(0, 80))
        .slice(0, 4)
    : [];
  const confidence = ["low", "medium", "high"].includes(row.confidence) ? row.confidence : "low";
  const windowHours = Number(row.window_hours);
  return {
    summary: summary || null,
    actions,
    parts,
    confidence,
    window_hours: Number.isFinite(windowHours)
      ? Math.max(0, Math.min(720, Math.round(windowHours)))
      : null,
  };
}

function parsePlans(text) {
  const plans = new Map();
  const cleaned = String(text || "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return plans;

  let body;
  try {
    body = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return plans;
  }

  const rows = Array.isArray(body) ? body : Array.isArray(body?.sites) ? body.sites : [];
  for (const row of rows) {
    if (!row || typeof row.site_id !== "string") continue;
    const plan = sanitizePlan(row);
    if (plan) plans.set(row.site_id, plan);
  }
  return plans;
}

const SYSTEM_PROMPT = [
  "You are the predictive maintenance planner for SiteWatch 360, a telecom tower operations platform.",
  "You receive telemetry-derived assessments for towers that need attention. Use only the supplied facts.",
  "Never invent sensor values, costs, dates or part numbers. If evidence is thin, lower the confidence.",
  'Return strict JSON only: {"sites":[{"site_id":"...","summary":"...","actions":["..."],"parts":["..."],"confidence":"low|medium|high","window_hours":72}]}',
  "Rules: summary at most 240 characters; 1-4 actions written as imperative dispatch instructions; 1-4 parts as generic component names; window_hours is when to act (0 means now); no markdown and no extra keys.",
].join(" ");

function buildPrompt(items, referencesBySite) {
  const towers = items.map((item) => ({
    site_id: item.site_id,
    site_name: item.site_name,
    status: item.status,
    priority: item.priority,
    score: item.score,
    observed: item.observed,
    signals: item.signals.map(({ label, detail }) => ({ label, detail })),
    projections: item.projections,
    reference_guidance: (referencesBySite.get(item.site_id) || []).map((reference) => ({
      title: reference.title,
      snippet: reference.snippet.slice(0, 300),
    })),
  }));

  return [
    { role: "system", content: SYSTEM_PROMPT },
    {
      role: "user",
      content: `As of ${new Date().toISOString()}, produce maintenance plans for these towers:\n${JSON.stringify(
        { towers }
      )}`,
    },
  ];
}

async function loadReferences(items) {
  const map = new Map();
  if (!exa.isConfigured() || !items.length) return map;

  await Promise.all(
    items.slice(0, MAX_EXA_SITES).map(async (item) => {
      const query = QUERY_BY_SIGNAL[item.signals[0]?.key] || QUERY_BY_SIGNAL.generator;
      const results = await exa.searchReference(query, { limit: 2, timeout: 6000 });
      if (results.length) map.set(item.site_id, results);
    })
  );
  return map;
}

function fingerprint(items) {
  return items
    .map((item) =>
      [
        item.site_id,
        item.score,
        Math.round(item.observed.generator_runtime_h ?? -1),
        Math.round(item.observed.diesel_level_pct ?? -1),
        Math.round(item.observed.temperature_peak_c ?? -1),
      ].join(":")
    )
    .sort()
    .join("|");
}

function aiCacheKey(scope, items) {
  return `${scope}::${fingerprint(items)}`;
}

async function enrich(items, scope, { force = false } = {}) {
  if (!items.length) return { engine: "local", model: null };

  const key = aiCacheKey(scope, items);
  const cached = aiCache.get(key);
  if (!force && cached && Date.now() - cached.at < AI_CACHE_TTL_MS) {
    applyEnrichment(items, cached);
    return { engine: cached.engine, model: cached.model };
  }

  const top = items.slice(0, MAX_AI_SITES);
  const referencesBySite = await loadReferences(top);

  let plans = new Map();
  let model = null;
  if (llm.isConfigured()) {
    const result = await llm.complete({
      messages: buildPrompt(top, referencesBySite),
      timeoutSeconds: Math.max(8, Number(process.env.ASSISTANT_AI_TIMEOUT_SECONDS || 30)),
      maxTokens: Math.max(800, Number(process.env.ASSISTANT_AI_MAX_TOKENS || 900)),
    });
    if (result?.text) {
      plans = parsePlans(result.text);
      if (plans.size) model = result.model;
    }
  }

  const entry = {
    at: Date.now(),
    plans,
    referencesBySite,
    engine: plans.size ? "ai" : "local",
    model,
  };

  if (aiCache.size >= AI_CACHE_MAX) {
    const oldest = aiCache.keys().next().value;
    if (oldest !== undefined) aiCache.delete(oldest);
  }
  aiCache.set(key, entry);

  applyEnrichment(items, entry);
  return { engine: entry.engine, model: entry.model };
}

function applyEnrichment(items, entry) {
  for (const item of items) {
    const references = entry.referencesBySite.get(item.site_id) || [];
    item.references = references;

    const plan = entry.plans.get(item.site_id);
    if (!plan) continue;

    item.plan = {
      summary: plan.summary || item.plan.summary,
      actions: plan.actions.length ? plan.actions : item.plan.actions,
      parts: plan.parts.length ? plan.parts : item.plan.parts,
      confidence: plan.confidence || item.plan.confidence,
      window_hours:
        plan.window_hours === null || plan.window_hours === undefined
          ? item.plan.window_hours
          : plan.window_hours,
    };
    item.ai = { used: true, model: entry.model };
  }
}

async function buildReport(auth, { force = false, ai = false } = {}) {
  const sites = await loadSites(auth);
  if (!sites.length) return [];

  const [alerts, signalSets] = await Promise.all([
    loadMaintenanceAlerts(sites),
    collectAllSignals(sites),
  ]);

  const alertsBySite = new Map();
  for (const alert of alerts) {
    if (!alertsBySite.has(alert.site_id)) alertsBySite.set(alert.site_id, []);
    alertsBySite.get(alert.site_id).push(alert);
  }

  const items = signalSets
    .map((signals) => assessSite(signals, alertsBySite.get(signals.site.id) || []))
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || a.site_id.localeCompare(b.site_id));

  const scope = scopeKey(auth);
  if (ai) {
    await enrich(items, scope, { force });
  } else {
    const cached = aiCache.get(aiCacheKey(scope, items));
    if (cached && Date.now() - cached.at < AI_CACHE_TTL_MS) applyEnrichment(items, cached);
  }
  return items;
}

/**
 * Cached report for a caller's scope. `ai` waits for one Groq/Exa enrichment
 * pass (used by the client's second request); without it a cached enrichment
 * is applied when available and the deterministic assessment returned as-is.
 * `force` bypasses the report and AI caches.
 */
async function getReport(auth, { force = false, ai = false } = {}) {
  const key = scopeKey(auth);
  const hit = reportCache.get(key);
  const fresh = hit && Date.now() - hit.at < REPORT_TTL_MS;
  const hitHasAi = fresh && hit.data.some((item) => item.ai?.used);
  if (!force && fresh) {
    if (!ai || hitHasAi) return hit.data;
    // The fast pass just cached this fingerprint: enrich in place instead of
    // re-reading every tower's telemetry.
    await enrich(hit.data, key, { force: false });
    if (hit.data.some((item) => item.ai?.used)) {
      reportCache.set(key, { at: Date.now(), data: hit.data });
    }
    return hit.data;
  }

  const data = await buildReport(auth, { force, ai });
  reportCache.set(key, { at: Date.now(), data });
  if (reportCache.size > 100) {
    const oldest = reportCache.keys().next().value;
    if (oldest !== undefined) reportCache.delete(oldest);
  }
  return data;
}

module.exports = { getReport, parsePlans, assessSite, runtimeTrend };
