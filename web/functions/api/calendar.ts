// Cloudflare Pages Function: GET /api/calendar
// ForexFactory ekonomski kalendar za tekuću nedelju (FairEconomy JSON feed).
// Keš 30 min: FairEconomy blokira previše česte zahteve.
// Radi samo za prijavljenog korisnika (Supabase token u Authorization headeru).

interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

const FEED_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
const CACHE_SECONDS = 30 * 60;
const CACHE_KEY = "https://skyhigh-cache.internal/ff-calendar-thisweek";

const clean = (v: string | undefined) => (v ?? "").replace(/^﻿/, "").trim();

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store", ...extra },
  });

async function isLoggedIn(request: Request, env: Env): Promise<boolean> {
  const auth = request.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return false;
  const url = clean(env.SUPABASE_URL).replace(/\/+$/, "");
  const key = clean(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!url || !key) return false;
  const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: auth } });
  return res.ok;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!(await isLoggedIn(request, env))) return json({ ok: false, error: "unauthorized" }, 401);

  const cache = caches.default;
  const cacheReq = new Request(CACHE_KEY);
  const cached = await cache.match(cacheReq);
  if (cached) {
    return json(await cached.json(), 200, { "X-Cache": "HIT" });
  }

  let events: unknown;
  try {
    const res = await fetch(FEED_URL, { headers: { "User-Agent": "SkyHigh-Journal/1.0" } });
    if (!res.ok) return json({ ok: false, error: `feed_${res.status}` }, 502);
    events = await res.json();
  } catch {
    return json({ ok: false, error: "feed_unreachable" }, 502);
  }

  const body = { ok: true, fetchedAt: new Date().toISOString(), events };
  await cache.put(cacheReq, new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${CACHE_SECONDS}` },
  }));
  return json(body, 200, { "X-Cache": "MISS" });
};
