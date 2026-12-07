-- SiteWatch 360 — Hardware devices
-- Per-tower Arduino / ESP32 credentials for the hardware ingest path.
-- Only the SHA-256 hash and a short display prefix are stored; the plain key is
-- shown once when the device is created or rotated. The Express server uses the
-- service_role key (bypasses RLS); the browser never reads this table.

CREATE TABLE IF NOT EXISTS devices (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id      TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,
  key_prefix   TEXT NOT NULL,
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ,
  created_by   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS devices_site_id_idx ON devices(site_id);

ALTER TABLE devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE devices FROM anon, authenticated;

-- Readings come from manual Control Center edits until hardware is provisioned.
INSERT INTO platform_settings (key, value)
VALUES ('data_source', '"control_center"'::jsonb)
ON CONFLICT (key) DO NOTHING;
