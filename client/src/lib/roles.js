import catalog from "../../../shared/role-catalog.json";

export const ALL_MODULES = catalog.modules;

export const ROLE_LABELS = Object.fromEntries(
  Object.entries(catalog.roles).map(([role, meta]) => [role, meta.label])
);

export const ROLE_DESCRIPTIONS = Object.fromEntries(
  Object.entries(catalog.roles).map(([role, meta]) => [role, meta.description])
);

function expand(list, all) {
  if (!Array.isArray(list)) return [];
  if (list.includes("all")) return all.slice();
  return list.filter((item) => all.includes(item));
}

export function modulesFor(role) {
  const meta = catalog.roles[role];
  return expand(meta ? meta.modules : catalog.roles.viewer.modules, catalog.modules);
}

export function capabilitiesFor(role) {
  return { ...(catalog.roles[role]?.capabilities || {}) };
}

export function can(role, capability) {
  return Boolean(capabilitiesFor(role)[capability]);
}

export function hasModule(role, module) {
  return modulesFor(role).includes(module);
}

export function roleLabel(role) {
  return ROLE_LABELS[role] || ROLE_LABELS.viewer;
}

export function roleDescription(role) {
  return ROLE_DESCRIPTIONS[role] || ROLE_DESCRIPTIONS.viewer;
}

// Roles a manager can assign inside an organization type, least privileged
// first. Mirrors server/lib/rbac.js.
export function rolesForOrgType(type) {
  return Object.entries(catalog.roles)
    .filter(([, meta]) => (meta.assignableTo || []).includes(type))
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([role]) => role);
}

// Which monitoring section an alert type belongs to, so a role only sees the
// toasts for channels it can actually open.
const ALERT_MODULE = {
  power_outage: "power",
  grid_outage: "power",
  low_fuel: "fuel",
  fuel_theft: "fuel",
  maintenance_due: "fuel",
  high_temperature: "environment",
  fire_smoke: "environment",
  smoke: "environment",
  flooding: "environment",
  flood_watch: "environment",
  equipment_fault: "environment",
  weather_alert: "environment",
  intrusion: "security",
  intrusion_detected: "security",
};

export function alertModuleForType(type) {
  return ALERT_MODULE[type] || null;
}
