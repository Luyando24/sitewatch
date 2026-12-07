-- SiteWatch 360 — tower address and hardware configuration
-- Every tower carries a physical address and a complete default configuration
-- (power sources plus the installed sensor set) so a freshly registered tower
-- is fully configured. RLS is already enabled and privileges revoked on sites
-- in 20261202100000_multi_tenant.sql; new columns inherit that.

ALTER TABLE sites ADD COLUMN IF NOT EXISTS address TEXT;

ALTER TABLE sites ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT jsonb_build_object(
  'power_sources', jsonb_build_array('grid', 'solar', 'generator'),
  'sensors', jsonb_build_array(
    'grid_voltage',
    'diesel_level',
    'generator_runtime',
    'temperature',
    'humidity',
    'rainfall',
    'water_level',
    'smoke',
    'door_open',
    'motion',
    'intrusion'
  )
);

-- Rows created before this migration may hold an empty or partial config;
-- bring them up to the same baseline as new towers.
UPDATE sites
SET config = jsonb_build_object(
  'power_sources', jsonb_build_array('grid', 'solar', 'generator'),
  'sensors', jsonb_build_array(
    'grid_voltage',
    'diesel_level',
    'generator_runtime',
    'temperature',
    'humidity',
    'rainfall',
    'water_level',
    'smoke',
    'door_open',
    'motion',
    'intrusion'
  )
)
WHERE config IS NULL OR config = '{}'::jsonb;
