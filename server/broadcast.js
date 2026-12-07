/**
 * Scoped socket broadcasts.
 * Sockets join one "site:<id>" room per tower in their organization's scope
 * (see index.js). Events reach only sockets in the matching room.
 */
function emitToSite(io, siteId, event, payload) {
  if (!io) return;
  io.to(`site:${siteId}`).emit(event, payload);
}

module.exports = { emitToSite };
