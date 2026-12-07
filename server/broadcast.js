/**
 * Scoped socket broadcasts.
 * Sockets join one "site:<id>" room per tower in their organization's scope
 * (see index.js). The platform owner joins a single platform room instead, so
 * towers created after the socket connected still deliver events.
 */
const ALL_SITES_ROOM = "scope:platform";

function emitToSite(io, siteId, event, payload) {
  if (!io) return;
  io.to(`site:${siteId}`).to(ALL_SITES_ROOM).emit(event, payload);
}

module.exports = { emitToSite, ALL_SITES_ROOM };
