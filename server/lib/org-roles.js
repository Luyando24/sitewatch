/**
 * Roles that may be assigned inside an organization, by organization type.
 * Derived from the shared role catalog so assignment rules stay in one place.
 * super_admin and the legacy operator role are never self-service roles.
 */
const { rolesForOrgType, isValidOrgRole } = require("./rbac");

module.exports = { rolesForOrgType, isValidOrgRole };
