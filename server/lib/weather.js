/**
 * OpenWeather forecast client.
 *
 * Free-tier 5-day / 3-hour forecast, fetched per site coordinate and cached.
 * When OPENWEATHER_API_KEY is unset or the API fails, every method returns
 * null/empty data so flood scoring falls back to on-site telemetry.
 */
const settings = require("./settings");

const ENDPOINT = "https://api.openweathermap.org/data/2.5/forecast";
const CACHE_TTL_MS = 10 * 60 * 1000;
const ERROR_TTL_MS = 5 * 60 * 1000;
const BLOCK_HOURS = 3;

const cache = new Map(); // `${lat},${lon}` → { at, data, promise }
let missingKeyWarned = false;

function apiKey() {
  return process.env.OPENWEATHER_API_KEY || "";
}

function isConfigured() {
  return Boolean(apiKey());
}

function coordKey(site) {
  const lat = Number(site.latitude);
  const lon = Number(site.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return `${lat.toFixed(3)},${lon.toFixed(3)}`;
}

async function fetchForecast(lat, lon) {
  const url = `${ENDPOINT}?lat=${lat}&lon=${lon}&units=metric&appid=${apiKey()}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`OpenWeather ${response.status}`);
  return response.json();
}

function round1(value) {
  return Math.round(Number(value) * 10) / 10;
}

function summarize(payload) {
  const blocks = (payload?.list || []).slice(0, 4); // next 12 hours
  let rain6 = 0;
  let rain12 = 0;
  let maxRate = 0;
  let thunderstorm = false;
  let heavyWindowAt = null;

  blocks.forEach((block, index) => {
    const volume = Number(block?.rain?.["3h"]) || 0;
    const rate = volume / BLOCK_HOURS;
    if (index < 2) rain6 += volume;
    rain12 += volume;
    if (rate > maxRate) maxRate = rate;
    if (rate >= 7 && !heavyWindowAt && block.dt) {
      heavyWindowAt = new Date(block.dt * 1000).toISOString();
    }
    for (const condition of block?.weather || []) {
      const code = Number(condition.id);
      if (code >= 200 && code < 300) thunderstorm = true;
    }
  });

  const first = blocks[0] || {};
  const condition = (first.weather || [])[0] || {};

  return {
    available: true,
    condition: condition.main || "Unknown",
    description: condition.description || "",
    icon: condition.icon || null,
    temp_c: first.main?.temp ?? null,
    rain_next_6h_mm: round1(rain6),
    rain_next_12h_mm: round1(rain12),
    max_rate_mm_h: round1(maxRate),
    thunderstorm,
    heavy_window_at: heavyWindowAt,
    fetched_at: new Date().toISOString(),
  };
}

async function loadForecast(site) {
  const key = coordKey(site);
  if (!isConfigured() || !key) return null;

  const now = Date.now();
  const entry = cache.get(key);
  if (entry?.promise) return entry.promise;
  if (entry && now < entry.expires) return entry.data;

  const lat = Number(site.latitude);
  const lon = Number(site.longitude);
  const promise = fetchForecast(lat, lon)
    .then((payload) => summarize(payload))
    .then((data) => {
      cache.set(key, { data, expires: Date.now() + CACHE_TTL_MS });
      return data;
    })
    .catch((err) => {
      console.warn(`OpenWeather forecast failed for ${site.id || key}:`, err.message);
      cache.set(key, { data: null, expires: Date.now() + ERROR_TTL_MS });
      return null;
    });

  cache.set(key, { promise, expires: now + ERROR_TTL_MS });
  return promise;
}

async function getSiteForecast(site) {
  if (!isConfigured()) {
    if (!missingKeyWarned) {
      console.log("Weather forecasts disabled — set OPENWEATHER_API_KEY to enable");
      missingKeyWarned = true;
    }
    return null;
  }
  if (!(await settings.weatherEnabled())) return null;
  return loadForecast(site);
}

/**
 * @returns {Promise<Object<string, object>>} site id → forecast summary
 */
async function forecastsForSites(sites) {
  if (!isConfigured() || !Array.isArray(sites) || sites.length === 0) return {};
  if (!(await settings.weatherEnabled())) return {};
  const entries = await Promise.all(
    sites.map(async (site) => [site.id, await loadForecast(site)])
  );
  const result = {};
  for (const [id, forecast] of entries) {
    if (forecast) result[id] = forecast;
  }
  return result;
}

module.exports = { getSiteForecast, forecastsForSites, isConfigured };
