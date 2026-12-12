import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * The property page renders one record, and that record lives in the integration server
 * (`npm run demo`, port 8788). Proxying keeps the page same-origin, so a `?listing=` link
 * works without CORS and without the page knowing where the API is hosted.
 */
const api = process.env.PROPERTY_API_ORIGIN ?? "http://127.0.0.1:8788";
const proxy = {
  "/api": { target: api, changeOrigin: true },
  "/photos": { target: api, changeOrigin: true },
};

/**
 * Extra hosts allowed to reach the dev server, e.g. a tunnel hostname. Comma-separated.
 * Vite rejects unknown Host headers unless they are listed here.
 */
const extraHosts = (process.env.VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS ?? "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean);

export default defineConfig({
  plugins: [react()],
  server: { port: 5191, strictPort: false, proxy, allowedHosts: extraHosts },
  preview: { port: 5191, strictPort: false, proxy, allowedHosts: extraHosts },
});
