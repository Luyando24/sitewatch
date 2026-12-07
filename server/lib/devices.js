/**
 * Device credentials for the hardware ingest path.
 * Keys are shown once (on create/rotate) and stored only as SHA-256 hashes plus
 * a short display prefix. Exactly one key maps to one tower.
 */
const crypto = require("crypto");
const db = require("../db");

const KEY_PREFIX = "swd_";
const TOUCH_INTERVAL_MS = 60 * 1000;

function hashKey(key) {
  return crypto.createHash("sha256").update(key).digest("hex");
}

function newKey() {
  const key = KEY_PREFIX + crypto.randomBytes(24).toString("hex");
  return { key, prefix: key.slice(0, 12), hash: hashKey(key) };
}

function publicDevice(row) {
  return {
    id: row.id,
    site_id: row.site_id,
    name: row.name,
    key_prefix: row.key_prefix,
    active: row.active,
    last_seen_at: row.last_seen_at,
    created_at: row.created_at,
  };
}

// Returns { device } or { status, error } for a rejected key.
async function authenticateDevice(rawKey) {
  const key = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!key) return { status: 401, error: "Device key required (x-device-key header)" };

  const { data, error } = await db
    .from("devices")
    .select("id, site_id, name, active, last_seen_at")
    .eq("key_hash", hashKey(key))
    .maybeSingle();

  if (error) return { status: 500, error: error.message };
  if (!data) return { status: 401, error: "Unknown device key" };
  if (!data.active) return { status: 403, error: "This device is disabled" };
  return { device: data };
}

// Throttled heartbeat so a fast-reporting node does not re-write its row on
// every single reading.
async function touchDevice(device) {
  const last = device.last_seen_at ? new Date(device.last_seen_at).getTime() : 0;
  if (Date.now() - last < TOUCH_INTERVAL_MS) return;
  await db.from("devices").update({ last_seen_at: new Date().toISOString() }).eq("id", device.id);
}

module.exports = { hashKey, newKey, publicDevice, authenticateDevice, touchDevice };
