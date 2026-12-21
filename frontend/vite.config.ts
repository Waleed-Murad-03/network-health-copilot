import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const API = process.env.API_PORT ?? "8000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: { exclude: ["maplibre-gl"] },
  server: {
    port: Number(process.env.PORT ?? 5173),
    proxy: {
      "/api": `http://localhost:${API}`,
      "/ws": { target: `ws://localhost:${API}`, ws: true },
    },
  },
});
