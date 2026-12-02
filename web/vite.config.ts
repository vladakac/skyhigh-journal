import { defineConfig, type Plugin } from "vite";

/**
 * Samo za lokalni razvoj: /api/calendar kao na Cloudflare-u (functions/api/calendar.ts),
 * jer Vite dev server ne pokreće Cloudflare funkcije. Keš 30 min u memoriji.
 */
function localCalendarApi(): Plugin {
  let cache: { at: number; body: string } | null = null;
  return {
    name: "local-calendar-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/calendar", async (_req, res) => {
        try {
          if (!cache || Date.now() - cache.at > 30 * 60_000) {
            const r = await fetch("https://nfs.faireconomy.media/ff_calendar_thisweek.json");
            if (!r.ok) throw new Error(`feed_${r.status}`);
            const events = await r.json();
            cache = { at: Date.now(), body: JSON.stringify({ ok: true, fetchedAt: new Date().toISOString(), events }) };
          }
          res.setHeader("Content-Type", "application/json");
          res.end(cache.body);
        } catch (e) {
          res.statusCode = 502;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));
        }
      });
    },
  };
}
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    localCalendarApi(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.ico", "apple-touch-icon-180x180.png", "logo.svg"],
      manifest: {
        name: "Trading Journal",
        short_name: "Journal",
        description: "Dnevnik trejdova sa automatskom MT4 sinhronizacijom",
        theme_color: "#0b0f17",
        background_color: "#0b0f17",
        display: "standalone",
        start_url: "/",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
});
