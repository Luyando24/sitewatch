/**
 * Scoped socket broadcasts.
 * Sockets join one "site:<id>" room per tower in their organization's scope
 * (see index.js). The platform owner joins a single platform room instead, so
 * towers created after the socket connected still deliver events.
 */
const ALL_SITES_ROOM = "scope:platform";

// `platformRoom: false` keeps an event out of the super-admin stream, which is
// how tenant-tower alerts avoid notifying the platform owner.
function emitToSite(io, siteId, siteEvent, payload, { platformRoom = true } = {}) {
  if (!io) return;
  let target = io.to(`site:${siteId}`);
  // BroadcastOperator.to() returns a new operator, so the result must be
  // reassigned; otherwise the emit only reaches the site room.
  if (platformRoom) target = target.to(ALL_SITES_ROOM);
  target.emit(siteEvent, payload);
}

// Reading and alert events are delivered per monitoring category so a role can
// never receive a channel it cannot open. Sockets join `site:<id>:cat:<cat>`
// for the categories their role allows (index.js); the platform room still
// receives everything for the platform owner.
function emitToSiteCategory(io, siteId, category, siteEvent, payload, { platformRoom = true } = {}) {
  if (!io) return;
  let target = io.to(`site:${siteId}:cat:${category}`);
  if (platformRoom) target = target.to(ALL_SITES_ROOM);
  target.emit(siteEvent, payload);
}

module.exports = { emitToSite, emitToSiteCategory, ALL_SITES_ROOM };
