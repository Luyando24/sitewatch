/**
 * Scoped socket broadcasts.
 * Sockets join "scope:all" (admins) or "site:<id>" rooms on connect
 * (see index.js). Events are delivered only to sockets in matching rooms.
 */
function emitToSite(io, siteId, event, payload) {
  if (!io) return;
  io.to("scope:all").to(`site:${siteId}`).emit(event, payload);
}

module.exports = { emitToSite };
