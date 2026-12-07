-- SiteWatch 360 — Lock down the Data API
-- The Express server accesses Postgres with the service_role key (bypasses RLS).
-- The browser never talks to Supabase directly, so anon/authenticated get no access.

ALTER TABLE sites       ENABLE ROW LEVEL SECURITY;
ALTER TABLE readings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants     ENABLE ROW LEVEL SECURITY;
ALTER TABLE sla_targets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE sites, readings, alerts, tenants, sla_targets FROM anon, authenticated;
REVOKE ALL ON SEQUENCE readings_id_seq, alerts_id_seq, tenants_id_seq, sla_targets_id_seq FROM anon, authenticated;
