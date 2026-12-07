/**
 * Roles that may be assigned inside an organization, by organization type.
 * super_admin and the legacy operator role are never self-service roles.
 */
function rolesForOrgType(type) {
  if (type === "platform") return ["admin"];
  if (type === "isp") return ["isp", "org_admin"];
  return ["vendor", "org_admin"];
}

function isValidOrgRole(type, role) {
  return rolesForOrgType(type).includes(role);
}

module.exports = { rolesForOrgType, isValidOrgRole };
