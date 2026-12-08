/**
 * SiteWatch 360 — Main Server Entry Point (HTTP Version)
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const express = require("express");
const http = require("http");
const cors = require("cors");
const compression = require("compression");
const { Server } = require("socket.io");
const { authenticateToken, canAccessSite } = require("./auth");
const { ALL_SITES_ROOM } = require("./broadcast");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CLIENT_URL || "http://localhost:5173", methods: ["GET", "POST"] },
});

// ─── Set Socket.io on App ─────────────────────────────────────────────────────
app.set("io", io);

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors({ origin: process.env.CLIENT_URL || "http://localhost:5173" }));
app.use(compression());
app.use(express.json());

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use("/api", require("./routes/screens"));
app.use("/api/sites", require("./routes/sites"));
app.use("/api/readings", require("./routes/readings"));
app.use("/api/alerts", require("./routes/alerts"));
app.use("/api/tenants", require("./routes/tenants"));
app.use("/api/orgs", require("./routes/orgs"));
app.use("/api/users", require("./routes/users"));
app.use("/api/devices", require("./routes/devices"));
app.use("/api/reports", require("./routes/reports"));
app.use("/api/assistant", require("./routes/assistant"));
app.use("/api/docs", require("./routes/docs"));
app.use("/api/admin", require("./routes/admin"));

// ─── Health check ─────────────────────────────────────────────────────────────
app.get("/api/health", (req, res) => res.json({ status: "ok", ts: new Date().toISOString() }));

// ─── Socket.IO ────────────────────────────────────────────────────────────────
// Sockets authenticate with the same access token as HTTP and join one room
// per tower in their scope. The platform owner (super_admin) joins every tower
// room; every other role stays inside its organization.

// CCTV is captured on the platform owner's browser only. Frames are relayed
// to the tower's room (tenants of that tower) and to other platform owners;
// nothing is stored beyond the newest frame per tower.
const CCTV_MAX_FRAME_CHARS = 400_000;
const cctvLastFrame = new Map();

function relayCctvFrame(socket, payload = {}) {
  const auth = socket.data.auth;
  const siteId = payload.siteId;
  if (!auth || !siteId || !canAccessSite(auth, siteId)) return;
  // Only the platform owner may capture and publish a feed.
  if (auth.role !== "super_admin") return;

  const frame = { siteId, at: Date.now(), live: payload.live !== false };
  if (frame.live) {
    if (typeof payload.image !== "string" || !payload.image.startsWith("data:image/jpeg")) return;
    if (payload.image.length > CCTV_MAX_FRAME_CHARS) return;
    frame.image = payload.image;
    frame.faces = Number.isFinite(payload.faces) ? payload.faces : 0;
    cctvLastFrame.set(siteId, frame);
  } else {
    cctvLastFrame.delete(siteId);
  }

  socket.to(`site:${siteId}:cctv`).to(ALL_SITES_ROOM).emit("cctv:frame", frame);
}

io.on("connection", async (socket) => {
  console.log(`🔌 Client connected: ${socket.id}`);

  const token = socket.handshake?.auth?.token;
  if (token) {
    try {
      const auth = await authenticateToken(token);
      if (auth && auth.approvalStatus !== "pending") {
        socket.data.auth = auth;
        if (auth.siteIds === null) {
          socket.join(ALL_SITES_ROOM);
        } else {
          const categories = auth.categories || [];
          const canWatchCctv = (auth.modules || []).includes("cctv");
          (auth.siteIds || []).forEach((id) => {
            socket.join(`site:${id}`);
            // Live readings and alerts are routed by category so a role only
            // receives the sensor streams its modules cover.
            categories.forEach((cat) => socket.join(`site:${id}:cat:${cat}`));
            if (canWatchCctv) socket.join(`site:${id}:cctv`);
          });
        }
      }
    } catch (err) {
      console.error("Socket auth error:", err.message);
    }
  }

  // A viewer that joins mid-broadcast gets the current frame immediately.
  socket.on("cctv:request", ({ siteId } = {}) => {
    const auth = socket.data.auth;
    if (!auth || !siteId || !canAccessSite(auth, siteId)) return;
    if (!(auth.modules || []).includes("cctv")) return;
    const frame = cctvLastFrame.get(siteId);
    if (frame && Date.now() - frame.at < 10_000) socket.emit("cctv:frame", frame);
  });

  socket.on("cctv:frame", (payload) => relayCctvFrame(socket, payload));

  socket.on("disconnect", () => console.log(`🔌 Client disconnected: ${socket.id}`));
});

// ─── Start server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  // No background data loops here: readings — and therefore alerts — only come
  // from manual injections in the Control Center and Demo controls.
  console.log(`🚀 SiteWatch 360 server running on http://localhost:${PORT}`);
});
