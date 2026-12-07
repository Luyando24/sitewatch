-- SiteWatch 360 — Multi-tenant model
-- Organizations own or rent tower capacity:
--   platform : the software owner (super_admin), owns some towers itself
--   vendor   : a tower owner hosted on the platform (owns towers)
--   isp      : an operator (Airtel/MTN/Zamtel) that rents capacity at towers
-- Idempotent so it can be re-applied safely.

-- ─── Organizations ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS organizations (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  type         TEXT NOT NULL CHECK (type IN ('platform','vendor','isp')),
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  plan         TEXT NOT NULL DEFAULT 'standard',
  monthly_fee  DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE organizations FROM anon, authenticated;

-- ─── Tower ownership (which org owns the physical site) ──────────────────────
ALTER TABLE sites
  ADD COLUMN IF NOT EXISTS owner_org_id TEXT REFERENCES organizations(id);
CREATE INDEX IF NOT EXISTS sites_owner_org_id_idx ON sites(owner_org_id);

-- ─── ISP tenancy (which org rents capacity at a site) ────────────────────────
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS tenant_org_id TEXT REFERENCES organizations(id);
CREATE INDEX IF NOT EXISTS tenants_tenant_org_id_idx ON tenants(tenant_org_id);
CREATE INDEX IF NOT EXISTS tenants_site_org_idx ON tenants(site_id, tenant_org_id);
