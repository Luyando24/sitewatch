/**
 * Device payload validation for the hardware ingest path.
 * Accepts a single reading or a batch ({ readings: [...] }) and rejects unknown
 * metrics or implausible values before anything reaches the database.
 */
const MAX_BATCH = 50;
const MAX_UNIT_LENGTH = 16;
const FUTURE_SKEW_MS = 5 * 60 * 1000;

const CATEGORIES = {
  power: {
    power_source: { unit: "enum", min: 0, max: 3, integer: true },
    grid_voltage: { unit: "V", min: 0, max: 400 },
    solar_output: { unit: "kW", min: 0, max: 100 },
  },
  fuel: {
    diesel_level: { unit: "%", min: 0, max: 100 },
    diesel_litres: { unit: "L", min: 0, max: 200000 },
    generator_runtime: { unit: "h", min: 0, max: 100000 },
    burn_rate: { unit: "L/h", min: 0, max: 2000 },
    theft_anomaly: { unit: "bool", min: 0, max: 1, integer: true },
  },
  environment: {
    temperature: { unit: "°C", min: -40, max: 80 },
    humidity: { unit: "%", min: 0, max: 100 },
    rainfall: { unit: "mm/h", min: 0, max: 500 },
    water_level: { unit: "cm", min: 0, max: 1000 },
    smoke: { unit: "ppm", min: 0, max: 10000 },
    door_open: { unit: "bool", min: 0, max: 1, integer: true },
    motion: { unit: "bool", min: 0, max: 1, integer: true },
    equipment_fault: { unit: "bool", min: 0, max: 1, integer: true },
  },
  security: {
    intrusion: { unit: "bool", min: 0, max: 1, integer: true },
    motion: { unit: "bool", min: 0, max: 1, integer: true },
    door_open: { unit: "bool", min: 0, max: 1, integer: true },
  },
};

function normalizeReading(raw, index) {
  const label = `Reading ${index + 1}`;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: `${label} must be an object` };
  }

  const category = String(raw.category || "").trim().toLowerCase();
  const metric = String(raw.metric || "").trim().toLowerCase();
  const spec = CATEGORIES[category]?.[metric];
  if (!spec) return { error: `${label}: unknown metric ${category}.${metric}` };

  const value = Number(raw.value);
  if (!Number.isFinite(value)) return { error: `${label}: value must be a number` };
  if (spec.integer && !Number.isInteger(value)) {
    return { error: `${label}: ${metric} must be a whole number` };
  }
  if (value < spec.min || value > spec.max) {
    return { error: `${label}: ${metric} must be between ${spec.min} and ${spec.max}` };
  }

  let timestamp = new Date().toISOString();
  if (raw.timestamp !== undefined && raw.timestamp !== null && raw.timestamp !== "") {
    const parsed = new Date(raw.timestamp);
    if (Number.isNaN(parsed.getTime())) return { error: `${label}: invalid timestamp` };
    if (parsed.getTime() > Date.now() + FUTURE_SKEW_MS) {
      return { error: `${label}: timestamp is in the future` };
    }
    timestamp = parsed.toISOString();
  }

  const unit =
    raw.unit === undefined || raw.unit === null
      ? spec.unit
      : String(raw.unit).trim().slice(0, MAX_UNIT_LENGTH) || spec.unit;

  return { reading: { category, metric, value, unit, timestamp } };
}

function parsePayload(body) {
  const source = body && typeof body === "object" ? body : {};
  const siteId = String(source.site_id ?? source.siteId ?? "").trim();
  const rows = Array.isArray(source.readings) ? source.readings : [source];

  if (!rows.length) return { error: "Send at least one reading" };
  if (rows.length > MAX_BATCH) {
    return { error: `Send at most ${MAX_BATCH} readings per request` };
  }

  const readings = [];
  for (let i = 0; i < rows.length; i += 1) {
    const parsed = normalizeReading(rows[i], i);
    if (parsed.error) return parsed;
    readings.push(parsed.reading);
  }

  return { readings, siteId };
}

module.exports = { CATEGORIES, MAX_BATCH, parsePayload };
