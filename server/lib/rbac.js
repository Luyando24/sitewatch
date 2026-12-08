/**
 * Role catalog + capabilities, shared with the client through
 * shared/role-catalog.json. Roles live in Supabase app_metadata; this file says
 * what each role may see and do. server/lib/org-roles.js and the client build
 * on the same catalog so the sidebar, route guards and API gates cannot drift.
 */
const catalog = require("../../shared/role-catalog.json");
const { ALERT_GROUPS } = require("./alert-groups");

const ALL_MODULES = catalog.modules;
const ALL_CATEGORIES = catalog.categories;

const EMPTY_CAPABILITIES = {
  manageUsers: false,
  manageDevices: false,
  manageSites: false,
  acknowledgeAlerts: false,
  viewRevenue: false,
  useAssistant: false,
  manageAlertRouting: false,
  platformAdmin: false,
};

function roleMeta(role) {
  return catalog.roles[role] || null;
}

function expand(list, all) {
  if (!Array.isArray(list)) return [];
  if (list.includes("all")) return all.slice();
  return list.filter((item) => all.includes(item));
}

function modulesFor(role) {
  const meta = roleMeta(role);
  // Unknown or unprovisioned roles fall back to the least-privileged role
  // instead of silently inheriting operator access.
  return expand(meta ? meta.modules : catalog.roles.viewer.modules, ALL_MODULES);
}

function categoriesFor(role) {
  const meta = roleMeta(role);
  return expand(meta ? meta.categories : catalog.roles.viewer.categories, ALL_CATEGORIES);
}

function capabilitiesFor(role) {
  const meta = roleMeta(role);
  return { ...EMPTY_CAPABILITIES, ...(meta?.capabilities || {}) };
}

function can(role, capability) {
  return Boolean(capabilitiesFor(role)[capability]);
}

function hasModule(auth, module) {
  return Boolean(auth?.modules?.includes(module));
}

function hasAllCategories(auth) {
  return Array.isArray(auth?.categories) && auth.categories.length === ALL_CATEGORIES.length;
}

function allowsCategory(auth, category) {
  return hasAllCategories(auth) || Boolean(auth?.categories?.includes(category));
}

// Alert types that belong to the reading categories a caller may see. Alert
// rows carry a type, not a category, so this mapping keeps e.g. a field
// technician from reading intrusion alerts.
const CATEGORY_ALERT_TYPES = {
  power: ALERT_GROUPS.power,
  fuel: ALERT_GROUPS.fuel,
  environment: [...ALERT_GROUPS.environment, ...(ALERT_GROUPS.weather || [])],
  security: ALERT_GROUPS.security,
};

function alertTypesFor(auth) {
  if (hasAllCategories(auth)) return null;
  const types = [];
  (auth?.categories || []).forEach((category) => {
    types.push(...(CATEGORY_ALERT_TYPES[category] || []));
  });
  return [...new Set(types)];
}

function rolesForOrgType(type) {
  return Object.entries(catalog.roles)
    .filter(([, meta]) => (meta.assignableTo || []).includes(type))
    .sort((a, b) => a[1].rank - b[1].rank)
    .map(([role]) => role);
}

function isValidOrgRole(type, role) {
  return rolesForOrgType(type).includes(role);
}

function roleLabel(role) {
  return roleMeta(role)?.label || catalog.roles.viewer.label;
}

module.exports = {
  catalog,
  ALL_MODULES,
  ALL_CATEGORIES,
  roleMeta,
  modulesFor,
  categoriesFor,
  capabilitiesFor,
  can,
  hasModule,
  hasAllCategories,
  allowsCategory,
  alertTypesFor,
  rolesForOrgType,
  isValidOrgRole,
  roleLabel,
};
