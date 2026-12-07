// SiteWatch 360 client — Vite configuration
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  // Load env from the repo root so the client shares the same .env as the server.
  envDir: fileURLToPath(new URL("..", import.meta.url)),
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:3001", changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor:  ["react", "react-dom", "react-router-dom"],
          charts:  ["recharts"],
          socket:  ["socket.io-client"],
          supabase:["@supabase/supabase-js"],
        },
      },
    },
  },
});
