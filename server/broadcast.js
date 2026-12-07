/**
 * Scoped socket broadcasts.
 * Sockets join one "site:<id>" room per tower in their organization's scope
 * (see index.js). The platform owner joins a single platform room instead, so
 * towers created after the socket connected still deliver events.
 */
const ALL_SITES_ROOM = "scope:platform";

// `platformRoom: false` keeps an event out of the super-admin stream, which is
// how tenant-tower alerts avoid notifying the platform owner.
function emitToSite(io, siteId, event, payload, { platformRoom = true } = {}) {
  if (!io) return;
  const target = io.to(`site:${siteId}`);
  if (platformRoom) target.to(ALL_SITES_ROOM);
  target.emit(event, payload);
}

module.exports = { emitToSite, ALL_SITES_ROOM };
