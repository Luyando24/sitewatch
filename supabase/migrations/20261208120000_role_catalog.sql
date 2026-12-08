-- RBAC role catalog.
-- Mirror of shared/role-catalog.json, which is the source of truth used by the
-- API and SPA at runtime. Keeping the roles in the database makes assignments
-- auditable and lets future SQL (views, scheduled jobs) reason about a role
-- without parsing app code.
--
-- The table is service-role only: RLS is enabled with no policies, so anon and
-- authenticated clients cannot read or write it through the Data API.

create table if not exists public.role_catalog (
  role text primary key,
  label text not null,
  description text not null default '',
  scope text not null check (scope in ('all', 'platform', 'org')),
  rank integer not null default 100,
  org_types text[] not null default '{}',
  modules text[] not null default '{}',
  categories text[] not null default '{}',
  capabilities jsonb not null default '{}'::jsonb,
  assignable boolean not null default false,
  protected boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.role_catalog enable row level security;

insert into public.role_catalog
  (role, label, description, scope, rank, org_types, modules, categories, capabilities, assignable, protected)
values
  ('super_admin', 'Platform Owner',
   'Full control of every organization, tower, module and setting on the platform',
   'all', 0, '{}', '{all}', '{all}',
   '{"manageUsers":true,"manageDevices":true,"manageSites":true,"acknowledgeAlerts":true,"viewRevenue":true,"useAssistant":true,"manageAlertRouting":true,"platformAdmin":true}',
   false, true),
  ('admin', 'Administrator',
   'Platform administrator: every module, organization and tower in the platform organization',
   'platform', 10, '{platform}', '{all}', '{all}',
   '{"manageUsers":true,"manageDevices":true,"manageSites":true,"acknowledgeAlerts":true,"viewRevenue":true,"useAssistant":true,"manageAlertRouting":true,"platformAdmin":true}',
   true, false),
  ('vendor', 'Tower Operator',
   'Runs the towers the vendor organization owns: monitoring, devices, tenants and its own staff',
   'org', 20, '{vendor}', '{overview,sites,power,fuel,security,cctv,environment,intelligence,commercial,reports,users,alertRouting}', '{all}',
   '{"manageUsers":true,"manageDevices":true,"manageSites":true,"acknowledgeAlerts":true,"viewRevenue":true,"useAssistant":true,"manageAlertRouting":true,"platformAdmin":false}',
   true, false),
  ('isp', 'ISP Operator',
   'Runs the tenancies an ISP rents: monitoring, commercial and its own staff. Hardware stays with the tower owner',
   'org', 20, '{isp}', '{overview,sites,power,fuel,security,cctv,environment,intelligence,commercial,reports,users,alertRouting}', '{all}',
   '{"manageUsers":true,"manageDevices":false,"manageSites":true,"acknowledgeAlerts":true,"viewRevenue":true,"useAssistant":true,"manageAlertRouting":true,"platformAdmin":false}',
   true, false),
  ('org_admin', 'Organization Admin',
   'Manages an organization''s towers, devices, staff and alert routing, scoped to the organization type',
   'org', 20, '{vendor,isp}', '{overview,sites,power,fuel,security,cctv,environment,intelligence,commercial,reports,users,alertRouting}', '{all}',
   '{"manageUsers":true,"manageDevices":true,"manageSites":true,"acknowledgeAlerts":true,"viewRevenue":true,"useAssistant":true,"manageAlertRouting":true,"platformAdmin":false}',
   true, false),
  ('noc', 'NOC Operator',
   'Watches every monitoring channel, acknowledges alerts and uses the assistant. No tenant, billing or staff access',
   'org', 30, '{platform,vendor,isp}', '{overview,sites,power,fuel,security,cctv,environment,intelligence,reports}', '{all}',
   '{"manageUsers":false,"manageDevices":false,"manageSites":false,"acknowledgeAlerts":true,"viewRevenue":false,"useAssistant":true,"manageAlertRouting":false,"platformAdmin":false}',
   true, false),
  ('field_tech', 'Field Technician',
   'Maintains power, fuel and environment hardware on site-owned towers and acknowledges the alerts they work',
   'org', 30, '{platform,vendor,isp}', '{overview,sites,power,fuel,environment}', '{power,fuel,environment}',
   '{"manageUsers":false,"manageDevices":true,"manageSites":false,"acknowledgeAlerts":true,"viewRevenue":false,"useAssistant":false,"manageAlertRouting":false,"platformAdmin":false}',
   true, false),
  ('security_analyst', 'Security Analyst',
   'Watches intrusion, CCTV and site access, acknowledges security alerts and nothing else',
   'org', 30, '{platform,vendor,isp}', '{overview,sites,security,cctv}', '{security}',
   '{"manageUsers":false,"manageDevices":false,"manageSites":false,"acknowledgeAlerts":true,"viewRevenue":false,"useAssistant":false,"manageAlertRouting":false,"platformAdmin":false}',
   true, false),
  ('commercial_analyst', 'Commercial Analyst',
   'Reads tenancies, utilization, revenue and reports, with no control over operations or hardware',
   'org', 30, '{platform,vendor,isp}', '{overview,sites,commercial,reports}', '{}',
   '{"manageUsers":false,"manageDevices":false,"manageSites":false,"acknowledgeAlerts":false,"viewRevenue":true,"useAssistant":false,"manageAlertRouting":false,"platformAdmin":false}',
   true, false),
  ('viewer', 'Viewer',
   'Read-only access to the overview, tower list and reports. Cannot change, acknowledge or manage anything',
   'org', 40, '{platform,vendor,isp}', '{overview,sites,reports}', '{all}',
   '{"manageUsers":false,"manageDevices":false,"manageSites":false,"acknowledgeAlerts":false,"viewRevenue":false,"useAssistant":false,"manageAlertRouting":false,"platformAdmin":false}',
   true, false),
  ('operator', 'Operator (legacy)',
   'Legacy platform operator: monitoring, commercial and reports on platform-owned towers',
   'platform', 90, '{}', '{overview,sites,power,fuel,security,cctv,environment,commercial,reports}', '{all}',
   '{"manageUsers":false,"manageDevices":false,"manageSites":true,"acknowledgeAlerts":true,"viewRevenue":true,"useAssistant":false,"manageAlertRouting":false,"platformAdmin":false}',
   false, true)
on conflict (role) do update set
  label = excluded.label,
  description = excluded.description,
  scope = excluded.scope,
  rank = excluded.rank,
  org_types = excluded.org_types,
  modules = excluded.modules,
  categories = excluded.categories,
  capabilities = excluded.capabilities,
  assignable = excluded.assignable,
  protected = excluded.protected,
  updated_at = now();

comment on table public.role_catalog is
  'RBAC roles. Source of truth is shared/role-catalog.json; this table mirrors it for auditing. Service role only.';
