-- SiteWatch 360 — per-organization alert email routing
-- Each organization stores the addresses that receive alerts for each group:
--   { "power": ["noc@example.com"], "environment": [...], "fuel": [...],
--     "security": [...], "weather": [...] }
-- Empty groups are omitted. RLS is already enabled and privileges revoked on
-- organizations in 20261202100000_multi_tenant.sql.

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS alert_emails JSONB NOT NULL DEFAULT '{}'::jsonb;
