/**
 * SiteWatch 360 — Main Server Entry Point (HTTP Version)
 */
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const express = require("express");
const http = require("http");
const cors = require("cors");
const compression = require("compression");
const { Server } = require("socket.io");
const { authenticateToken } = require("./auth");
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
app.use("/api/admin", require("./routes/admin"));

// ─── Health check ─────────────────────────────────────────────────────────────
app.get("/api/health", (req, res) => res.json({ status: "ok", ts: new Date().toISOString() }));

// ─── Socket.IO ────────────────────────────────────────────────────────────────
// Sockets authenticate with the same access token as HTTP and join one room
// per tower in their scope. The platform owner (super_admin) joins every tower
// room; every other role stays inside its organization.
io.on("connection", async (socket) => {
  console.log(`🔌 Client connected: ${socket.id}`);

  const token = socket.handshake?.auth?.token;
  if (token) {
    try {
      const auth = await authenticateToken(token);
      if (auth && auth.approvalStatus !== "pending") {
        if (auth.siteIds === null) {
          socket.join(ALL_SITES_ROOM);
        } else {
          (auth.siteIds || []).forEach((id) => socket.join(`site:${id}`));
        }
      }
    } catch (err) {
      console.error("Socket auth error:", err.message);
    }
  }

  socket.on("disconnect", () => console.log(`🔌 Client disconnected: ${socket.id}`));
});

// ─── Start server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  // No background data loops here: readings — and therefore alerts — only come
  // from manual injections in the Control Center and Demo controls.
  console.log(`🚀 SiteWatch 360 server running on http://localhost:${PORT}`);
});
