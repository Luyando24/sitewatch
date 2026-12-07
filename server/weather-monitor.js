/**
 * Realtime weather monitor — polls OpenWeather forecasts for every site and
 * raises weather alerts when heavy rain or thunderstorms threaten flooding.
 * Runs quietly when OPENWEATHER_API_KEY is absent.
 */
const db = require("./db");
const { forecastsForSites, isConfigured } = require("./lib/weather");
const { raiseAlert } = require("./alerts");

const INTERVAL_MS = 15 * 60 * 1000;
const COOLDOWN_MS = 3 * 60 * 60 * 1000;

const recent = new Map(); // `${siteId}:${severity}` → last fired at

function classify(forecast) {
  const rain = Number(forecast?.rain_next_6h_mm) || 0;
  if (rain >= 40 || (forecast.thunderstorm && rain >= 25)) return "high";
  if (rain >= 20) return "medium";
  return null;
}

async function evaluate(io) {
  if (!isConfigured()) return;
  const { data: sites, error } = await db
    .from("sites")
    .select("id, name, latitude, longitude");
  if (error) {
    console.error("Weather monitor site query failed:", error.message);
    return;
  }
  if (!sites?.length) return;

  const forecasts = await forecastsForSites(sites);
  const now = Date.now();

  for (const site of sites) {
    const forecast = forecasts[site.id];
    if (!forecast) continue;

    const severity = classify(forecast);
    if (!severity) continue;

    const key = `${site.id}:${severity}`;
    if (recent.has(key) && now - recent.get(key) < COOLDOWN_MS) continue;
    recent.set(key, now);

    const rain = forecast.rain_next_6h_mm;
    const hours = forecast.heavy_window_at
      ? new Date(forecast.heavy_window_at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
      : null;
    const thunder = forecast.thunderstorm ? " with thunderstorms" : "";
    const message = severity === "high"
      ? `Heavy rain forecast — ${rain} mm expected in the next 6h${thunder}${
          hours ? `, heaviest around ${hours}` : ""
        }; flooding risk rising`
      : `Rain forecast — ${rain} mm expected in the next 6h; monitor site drainage`;

    await raiseAlert(io, { site_id: site.id, type: "weather_alert", severity, message });
  }
}

function startWeatherMonitor(io) {
  evaluate(io).catch((err) => console.error("Weather monitor error:", err.message));
  const timer = setInterval(() => {
    evaluate(io).catch((err) => console.error("Weather monitor error:", err.message));
  }, INTERVAL_MS);
  if (timer.unref) timer.unref();
  return timer;
}

module.exports = { startWeatherMonitor, evaluate };
