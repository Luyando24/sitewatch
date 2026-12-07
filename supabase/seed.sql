-- SiteWatch 360 — Demo Seed
-- Loaded automatically by `supabase db reset` (see [db.seed] in config.toml).
-- Idempotent for reference data; readings/alerts are cleared and regenerated
-- with timestamps relative to NOW(), matching server/seed.js scenarios.

-- ─── Organizations ───────────────────────────────────────────────────────────
-- platform: the software owner (super_admin); also owns some towers
-- vendor  : a hosted tower owner
-- isp     : Airtel / MTN / Zamtel, renting capacity at towers
INSERT INTO organizations (id, name, type, plan, monthly_fee) VALUES
  ('org_platform', 'SiteWatch 360',      'platform', 'enterprise', 0),
  ('org_zambezi',  'Zambezi Towers Ltd', 'vendor',   'growth',     4500),
  ('org_airtel',   'Airtel Zambia',      'isp',      'standard',   0),
  ('org_mtn',      'MTN Zambia',         'isp',      'standard',   0),
  ('org_zamtel',   'Zamtel',             'isp',      'standard',   0)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  type = EXCLUDED.type,
  plan = EXCLUDED.plan,
  monthly_fee = EXCLUDED.monthly_fee;

-- ─── Sites (owner_org_id = which org owns the physical tower) ────────────────
INSERT INTO sites (id, name, latitude, longitude, tower_type, capacity, status, owner_org_id) VALUES
  ('LSK-001', 'Lusaka Central',     -15.4167, 28.2833, 'macro', 6, 'up',       'org_platform'),
  ('LSK-002', 'Kalingalinga Hub',   -15.4180, 28.3200, 'micro', 4, 'degraded', 'org_platform'),
  ('LSK-003', 'Kabulonga Heights',  -15.4160, 28.3500, 'macro', 5, 'up',       'org_platform'),
  ('LSK-004', 'Matero East Grid',   -15.3800, 28.2500, 'macro', 4, 'degraded', 'org_zambezi'),
  ('LSK-005', 'Chilungululu Relay', -15.4500, 28.3000, 'macro', 6, 'down',     'org_zambezi')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  latitude = EXCLUDED.latitude,
  longitude = EXCLUDED.longitude,
  tower_type = EXCLUDED.tower_type,
  capacity = EXCLUDED.capacity,
  status = EXCLUDED.status,
  owner_org_id = EXCLUDED.owner_org_id;

INSERT INTO sla_targets (site_id, target_uptime_pct) VALUES
  ('LSK-001', 99.9),
  ('LSK-002', 99.5),
  ('LSK-003', 99.5),
  ('LSK-004', 99.0),
  ('LSK-005', 99.9)
ON CONFLICT (site_id) DO UPDATE SET target_uptime_pct = EXCLUDED.target_uptime_pct;

-- ─── ISP tenancies (tenant_org_id links to the renting ISP) ───────────────────
-- Rebuilt each seed so the directory reflects Airtel / MTN / Zamtel.
DELETE FROM tenants;

INSERT INTO tenants (site_id, tenant_name, equipment_type, monthly_revenue, tenant_org_id) VALUES
  ('LSK-001', 'Airtel Zambia', 'LTE 4G',    85000, 'org_airtel'),
  ('LSK-001', 'MTN Zambia',    'GSM 2G',    42000, 'org_mtn'),
  ('LSK-001', 'Zamtel',        'LTE 4G',    38000, 'org_zamtel'),
  ('LSK-002', 'Airtel Zambia', 'LTE 4G',    85000, 'org_airtel'),
  ('LSK-002', 'MTN Zambia',    'GSM 3G',    42000, 'org_mtn'),
  ('LSK-003', 'Airtel Zambia', '5G NR',    120000, 'org_airtel'),
  ('LSK-003', 'MTN Zambia',    'LTE 4G',    85000, 'org_mtn'),
  ('LSK-003', 'Zamtel',        'Microwave', 25000, 'org_zamtel'),
  ('LSK-004', 'Airtel Zambia', 'LTE 4G',    85000, 'org_airtel'),
  ('LSK-004', 'MTN Zambia',    'LTE 4G',    85000, 'org_mtn'),
  ('LSK-004', 'Zamtel',        'GSM 2G',    28000, 'org_zamtel'),
  ('LSK-005', 'Airtel Zambia', 'LTE 4G',    85000, 'org_airtel');

-- ─── Reset demo time-series ──────────────────────────────────────────────────
DELETE FROM readings;
DELETE FROM alerts;

-- ─── LSK-001: normal operation on grid ───────────────────────────────────────
INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-001', 'power', 'power_source', 1, 'enum', NOW() - make_interval(mins => m)
FROM generate_series(0, 60) AS m;

INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-001', v.category, v.metric, v.value, v.unit, NOW() - make_interval(mins => m)
FROM generate_series(0, 60) AS m
CROSS JOIN LATERAL (VALUES
  ('power',       'grid_voltage',      228 + random() * 4,  'V'),
  ('fuel',        'diesel_level',       72 + random() * 6,  '%'),
  ('environment', 'temperature',        24 + random() * 4,  '°C'),
  ('environment', 'humidity',           50 + random() * 15, '%'),
  ('environment', 'door_open',          0,                   'bool'),
  ('environment', 'motion',             0,                   'bool'),
  ('fuel',        'generator_runtime',  45 + random() * 2,  'h')
) AS v(category, metric, value, unit);

-- ─── LSK-002: generator failover 40 minutes ago ──────────────────────────────
INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-002', 'power', 'power_source', 1, 'enum', NOW() - make_interval(mins => m)
FROM generate_series(41, 60) AS m;

INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-002', 'power', 'grid_voltage', 228 + random() * 4, 'V', NOW() - make_interval(mins => m)
FROM generate_series(41, 60) AS m;

INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-002', v.category, v.metric, v.value, v.unit, NOW() - make_interval(mins => m)
FROM generate_series(0, 40) AS m
CROSS JOIN LATERAL (VALUES
  ('power',       'power_source',      3,                              'enum'),
  ('power',       'grid_voltage',      0,                              'V'),
  ('fuel',        'diesel_level',      68 - (40 - m) * 0.1,           '%'),
  ('fuel',        'generator_runtime', (40 - m) / 60.0,               'h'),
  ('environment', 'temperature',       28 + random() * 5,             '°C')
) AS v(category, metric, value, unit);

-- ─── LSK-003: fuel theft 25 minutes ago ──────────────────────────────────────
INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-003', 'power', 'power_source', 1, 'enum', NOW() - make_interval(mins => m)
FROM generate_series(26, 60) AS m;

INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-003', 'fuel', 'diesel_level', 82 + random() * 4, '%', NOW() - make_interval(mins => m)
FROM generate_series(26, 60) AS m;

INSERT INTO readings (site_id, category, metric, value, unit, timestamp) VALUES
  ('LSK-003', 'fuel', 'diesel_level',  58, '%',    NOW() - INTERVAL '25 minutes'),
  ('LSK-003', 'fuel', 'theft_anomaly', 1,  'bool', NOW() - INTERVAL '25 minutes');

INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-003', v.category, v.metric, v.value, v.unit, NOW() - make_interval(mins => m)
FROM generate_series(0, 24) AS m
CROSS JOIN LATERAL (VALUES
  ('power',       'power_source', 1,                  'enum'),
  ('fuel',        'diesel_level', 56 + random() * 4,  '%'),
  ('environment', 'temperature',  26 + random() * 4,  '°C')
) AS v(category, metric, value, unit);

-- ─── LSK-004: high temperature alert ─────────────────────────────────────────
INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-004', 'power', 'power_source', 1, 'enum', NOW() - make_interval(mins => m)
FROM generate_series(0, 60) AS m;

INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-004', v.category, v.metric, v.value, v.unit, NOW() - make_interval(mins => m)
FROM generate_series(0, 60) AS m
CROSS JOIN LATERAL (VALUES
  ('environment', 'temperature',
    CASE WHEN m <= 30 THEN 47 + random() * 5 ELSE 28 + random() * 4 END, '°C'),
  ('environment', 'humidity', 55 + random() * 20, '%'),
  ('environment', 'smoke',
    CASE WHEN m <= 30 THEN 55 + random() * 25 ELSE random() * 5 END, 'ppm'),
  ('fuel', 'diesel_level', 60 + random() * 5, '%')
) AS v(category, metric, value, unit);

-- ─── LSK-005: grid outage + critically low fuel ──────────────────────────────
INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-005', v.category, v.metric, v.value, v.unit, NOW() - make_interval(mins => m)
FROM generate_series(51, 60) AS m
CROSS JOIN LATERAL (VALUES
  ('power', 'power_source', 1,                 'enum'),
  ('fuel',  'diesel_level', 18 + random() * 4, '%')
) AS v(category, metric, value, unit);

INSERT INTO readings (site_id, category, metric, value, unit, timestamp)
SELECT 'LSK-005', v.category, v.metric, v.value, v.unit, NOW() - make_interval(mins => m)
FROM generate_series(0, 50) AS m
CROSS JOIN LATERAL (VALUES
  ('power',       'power_source',      3,                                        'enum'),
  ('power',       'grid_voltage',      0,                                        'V'),
  ('fuel',        'diesel_level',      GREATEST(0, 20 - (50 - m) * 0.35),        '%'),
  ('fuel',        'generator_runtime', (50 - m) / 60.0,                          'h'),
  ('environment', 'temperature',       29 + random() * 6,                        '°C')
) AS v(category, metric, value, unit);

-- ─── Demo alerts ─────────────────────────────────────────────────────────────
INSERT INTO alerts (site_id, type, severity, message, triggered_at, acknowledged, acknowledged_by, acknowledged_at) VALUES
  ('LSK-002', 'grid_outage', 'high',
   'Grid power lost — running on generator (failover active)',
   NOW() - INTERVAL '40 minutes', FALSE, NULL, NULL),
  ('LSK-003', 'fuel_theft', 'critical',
   'Fuel theft anomaly detected — diesel dropped 28% faster than expected burn rate',
   NOW() - INTERVAL '25 minutes', FALSE, NULL, NULL),
  ('LSK-004', 'high_temperature', 'critical',
   'Critical temperature 51°C — cooling system failure suspected',
   NOW() - INTERVAL '30 minutes', FALSE, NULL, NULL),
  ('LSK-004', 'fire_smoke', 'critical',
   'Smoke/fire alert — smoke level 72 ppm at site',
   NOW() - INTERVAL '29 minutes', FALSE, NULL, NULL),
  ('LSK-005', 'low_fuel', 'critical',
   'Diesel level critically low at 6% — immediate refuel required',
   NOW() - INTERVAL '5 minutes', FALSE, NULL, NULL),
  ('LSK-005', 'grid_outage', 'high',
   'Grid power lost — running on generator, fuel critically low',
   NOW() - INTERVAL '50 minutes', FALSE, NULL, NULL),
  ('LSK-001', 'maintenance_due', 'medium',
   'Generator runtime 46h — service recommended (threshold: 200h)',
   NOW() - INTERVAL '10 minutes', TRUE, 'admin', NOW() - INTERVAL '5 minutes');
