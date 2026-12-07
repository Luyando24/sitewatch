/**
 * Platform settings — small key/value store in Supabase, cached briefly.
 * Only the service role reads this table; admins change values through
 * /api/admin/settings. Missing rows or a missing table fall back to defaults.
 */
const db = require("../db");

const CACHE_TTL_MS = 30_000;
const DATA_SOURCES = ["control_center", "hardware"];
const DEFAULTS = { weather_enabled: true, data_source: "control_center" };

let cache = { ...DEFAULTS };
let expiresAt = 0;

async function refresh() {
  const { data, error } = await db.from("platform_settings").select("key, value");
  if (!error && Array.isArray(data)) {
    const next = { ...DEFAULTS };
    data.forEach((row) => {
      if (row.key in DEFAULTS) next[row.key] = row.value;
    });
    // A malformed stored value must not lock the platform out of a known mode.
    if (!DATA_SOURCES.includes(next.data_source)) next.data_source = "control_center";
    cache = next;
  }
  expiresAt = Date.now() + CACHE_TTL_MS;
  return cache;
}

async function getSettings() {
  if (Date.now() >= expiresAt) {
    try {
      await refresh();
    } catch {
      // keep the last known values; defaults apply before the first read
    }
  }
  return { ...cache };
}

async function setSetting(key, value) {
  if (!(key in DEFAULTS)) throw new Error(`Unknown setting: ${key}`);
  const { error } = await db
    .from("platform_settings")
    .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) {
    if (/PGRST205|does not exist|Could not find the table/i.test(`${error.code} ${error.message}`)) {
      throw new Error(
        "Platform settings table is missing — apply supabase/migrations/20261207130000_platform_settings.sql in the Supabase SQL editor"
      );
    }
    throw new Error(error.message);
  }
  cache = { ...cache, [key]: value };
  expiresAt = Date.now() + CACHE_TTL_MS;
  return { ...cache };
}

async function weatherEnabled() {
  const values = await getSettings();
  return values.weather_enabled !== false;
}

// "control_center" — readings come from manual admin edits.
// "hardware" — readings come from provisioned Arduino/ESP32 devices.
async function dataSource() {
  const values = await getSettings();
  return DATA_SOURCES.includes(values.data_source) ? values.data_source : "control_center";
}

module.exports = { getSettings, setSetting, weatherEnabled, dataSource, DATA_SOURCES };
