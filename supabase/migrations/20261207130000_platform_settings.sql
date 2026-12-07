-- SiteWatch 360 — Platform settings
-- Key/value store for platform-wide toggles that admins change at runtime.
-- The Express server uses the service_role key (bypasses RLS); the browser never reads this table.

CREATE TABLE IF NOT EXISTS platform_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE platform_settings FROM anon, authenticated;

-- Weather forecasts are on by default; the toggle only overrides this row.
INSERT INTO platform_settings (key, value)
VALUES ('weather_enabled', 'true'::jsonb)
ON CONFLICT (key) DO NOTHING;
