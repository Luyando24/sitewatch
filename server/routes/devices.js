/**
 * /api/devices — hardware credentials for a tower.
 *
 * A device is an Arduino / ESP32 node that posts readings with its own key. Keys
 * are returned once on create/rotate and stored hashed. Roles with the
 * manageDevices capability (tower operators, org admins and field technicians)
 * may manage devices on towers their organization owns; platform administrators
 * may manage any tower. ISP tenants that merely rent the tower cannot.
 */
const express = require("express");
const db = require("../db");
const { requireAuth, canAccessSite } = require("../auth");
const { newKey, publicDevice } = require("../lib/devices");
const router = express.Router();

const PLATFORM_MANAGERS = ["admin", "super_admin"];
const DEVICE_COLUMNS = "id, site_id, name, key_prefix, active, last_seen_at, created_at";

// One hardware node per sensor in the tower catalog. Seeding is idempotent, so
// a tower always converges on the full set without duplicating existing names.
const SENSOR_NAMES = [
  "Grid voltage",
  "Diesel level",
  "Generator runtime",
  "Temperature",
  "Humidity",
  "Rainfall",
  "Water level",
  "Smoke",
  "Door",
  "Motion",
  "Intrusion",
].map((label) => `${label} sensor`);

const cleanText = (value) => (typeof value === "string" ? value.trim() : "");

function missingTable(error) {
  return (
    error?.code === "PGRST205" ||
    error?.code === "42P01" ||
    /does not exist|Could not find the table/i.test(`${error?.code} ${error?.message}`)
  );
}

function tableMissingResponse(res) {
  return res.status(500).json({
    error:
      "The devices table is not provisioned — apply " +
      "supabase/migrations/20261207160000_devices.sql in the Supabase SQL editor",
  });
}

async function canManageDevices(auth, siteId) {
  if (!canAccessSite(auth, siteId)) return false;
  if (!auth.capabilities?.manageDevices) return false;
  if (PLATFORM_MANAGERS.includes(auth.role)) return true;
  if (!auth.orgId) return false;
  const { data } = await db
    .from("sites")
    .select("owner_org_id")
    .eq("id", siteId)
    .maybeSingle();
  return Boolean(data && data.owner_org_id === auth.orgId);
}

async function loadDevice(id) {
  const { data, error } = await db
    .from("devices")
    .select(DEVICE_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  return { device: data, error };
}

// GET /api/devices?site_id= — devices attached to one tower
router.get("/", requireAuth, async (req, res) => {
  try {
    const siteId = cleanText(req.query.site_id);
    if (!siteId) return res.status(400).json({ error: "site_id is required" });
    if (!(await canManageDevices(req.auth, siteId))) {
      return res.status(403).json({ error: "You cannot manage devices for this tower" });
    }

    const { data, error } = await db
      .from("devices")
      .select(DEVICE_COLUMNS)
      .eq("site_id", siteId)
      .order("created_at", { ascending: true });

    if (error) return missingTable(error) ? tableMissingResponse(res) : res.status(500).json({ error: error.message });
    res.json((data || []).map(publicDevice));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/devices — register a device and return its key exactly once
router.post("/", requireAuth, async (req, res) => {
  try {
    const body = req.body || {};
    const siteId = cleanText(body.site_id);
    const name = cleanText(body.name);
    if (!siteId) return res.status(400).json({ error: "site_id is required" });
    if (name.length < 2 || name.length > 60) {
      return res.status(400).json({ error: "Device name must be 2 to 60 characters" });
    }
    if (!(await canManageDevices(req.auth, siteId))) {
      return res.status(403).json({ error: "You cannot manage devices for this tower" });
    }

    const generated = newKey();
    const { data, error } = await db
      .from("devices")
      .insert({
        site_id: siteId,
        name,
        key_hash: generated.hash,
        key_prefix: generated.prefix,
        created_by: req.auth.email || null,
      })
      .select(DEVICE_COLUMNS)
      .single();

    if (error) {
      if (error.code === "23503") return res.status(404).json({ error: "Site not found" });
      if (missingTable(error)) return tableMissingResponse(res);
      return res.status(500).json({ error: error.message });
    }

    res.status(201).json({ device: publicDevice(data), api_key: generated.key });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/devices/seed — register one device per tower sensor, skipping names
// that already exist. Each newly created key is returned once.
router.post("/seed", requireAuth, async (req, res) => {
  try {
    const siteId = cleanText(req.body?.site_id);
    if (!siteId) return res.status(400).json({ error: "site_id is required" });
    if (!(await canManageDevices(req.auth, siteId))) {
      return res.status(403).json({ error: "You cannot manage devices for this tower" });
    }

    const { data: existing, error: readError } = await db
      .from("devices")
      .select("name")
      .eq("site_id", siteId);
    if (readError) {
      return missingTable(readError) ? tableMissingResponse(res) : res.status(500).json({ error: readError.message });
    }

    const have = new Set((existing || []).map((d) => String(d.name).trim().toLowerCase()));
    const missing = SENSOR_NAMES.filter((name) => !have.has(name.toLowerCase()));

    let created = [];
    if (missing.length) {
      const generated = missing.map((name) => ({ name, ...newKey() }));
      const { data, error } = await db
        .from("devices")
        .insert(
          generated.map((g) => ({
            site_id: siteId,
            name: g.name,
            key_hash: g.hash,
            key_prefix: g.prefix,
            created_by: req.auth.email || null,
          }))
        )
        .select(DEVICE_COLUMNS);

      if (error) {
        if (error.code === "23503") return res.status(404).json({ error: "Site not found" });
        return missingTable(error) ? tableMissingResponse(res) : res.status(500).json({ error: error.message });
      }

      const keyByName = new Map(generated.map((g) => [g.name, g.key]));
      created = (data || []).map((row) => ({
        device: publicDevice(row),
        api_key: keyByName.get(row.name),
      }));
    }

    const { data, error } = await db
      .from("devices")
      .select(DEVICE_COLUMNS)
      .eq("site_id", siteId)
      .order("created_at", { ascending: true });
    if (error) {
      return missingTable(error) ? tableMissingResponse(res) : res.status(500).json({ error: error.message });
    }

    res.status(missing.length ? 201 : 200).json({
      created,
      skipped: SENSOR_NAMES.length - missing.length,
      devices: (data || []).map(publicDevice),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/devices/:id — rename or enable/disable
router.patch("/:id", requireAuth, async (req, res) => {
  try {
    const { device, error: loadError } = await loadDevice(req.params.id);
    if (loadError) return missingTable(loadError) ? tableMissingResponse(res) : res.status(500).json({ error: loadError.message });
    if (!device) return res.status(404).json({ error: "Device not found" });
    if (!(await canManageDevices(req.auth, device.site_id))) {
      return res.status(403).json({ error: "You cannot manage devices for this tower" });
    }

    const body = req.body || {};
    const updates = {};
    if (body.name !== undefined) {
      const name = cleanText(body.name);
      if (name.length < 2 || name.length > 60) {
        return res.status(400).json({ error: "Device name must be 2 to 60 characters" });
      }
      updates.name = name;
    }
    if (body.active !== undefined) {
      if (typeof body.active !== "boolean") {
        return res.status(400).json({ error: "active must be true or false" });
      }
      updates.active = body.active;
    }
    if (!Object.keys(updates).length) {
      return res.status(400).json({ error: "No changes supplied" });
    }

    const { data, error } = await db
      .from("devices")
      .update(updates)
      .eq("id", device.id)
      .select(DEVICE_COLUMNS)
      .single();
    if (error) {
      if (error.code === "PGRST116") return res.status(404).json({ error: "Device not found" });
      return res.status(500).json({ error: error.message });
    }

    res.json(publicDevice(data));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/devices/:id/rotate — replace the key; the old key stops working
router.post("/:id/rotate", requireAuth, async (req, res) => {
  try {
    const { device, error: loadError } = await loadDevice(req.params.id);
    if (loadError) return missingTable(loadError) ? tableMissingResponse(res) : res.status(500).json({ error: loadError.message });
    if (!device) return res.status(404).json({ error: "Device not found" });
    if (!(await canManageDevices(req.auth, device.site_id))) {
      return res.status(403).json({ error: "You cannot manage devices for this tower" });
    }

    const generated = newKey();
    const { data, error } = await db
      .from("devices")
      .update({ key_hash: generated.hash, key_prefix: generated.prefix })
      .eq("id", device.id)
      .select(DEVICE_COLUMNS)
      .single();
    if (error) return res.status(500).json({ error: error.message });

    res.json({ device: publicDevice(data), api_key: generated.key });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
