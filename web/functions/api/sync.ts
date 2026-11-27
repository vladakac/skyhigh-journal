// Cloudflare Pages Function: POST /api/sync
// Prima podatke od MT4 EA-a i prosleđuje ih Supabase funkciji sync_ingest.
// EA šalje API ključ u headeru X-Api-Key; u bazi se poredi samo njegov SHA-256 hash.

interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// GET /api/sync - provera da li je URL ispravan (otvori u browseru)
export const onRequestGet: PagesFunction<Env> = async () =>
  json({ ok: true, service: "trading-journal-sync" });

// uklanja BOM i razmake koji se lako uvuku pri kopiranju tajni
const clean = (v: string | undefined) => (v ?? "").replace(/^﻿/, "").trim();

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const supabaseUrl = clean(env.SUPABASE_URL).replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  const serviceKey = clean(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!supabaseUrl || !serviceKey) {
    return json({ ok: false, error: "server_not_configured" }, 500);
  }

  const apiKey = request.headers.get("X-Api-Key")?.trim();
  if (!apiKey) return json({ ok: false, error: "missing_api_key" }, 401);

  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return json({ ok: false, error: "payload_too_large" }, 413);

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return json({ ok: false, error: "invalid_payload" }, 400);
  }

  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/rest/v1/rpc/sync_ingest`, {
      method: "POST",
      headers: {
        apikey: serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_key_hash: await sha256Hex(apiKey), p_payload: payload }),
    });
  } catch (e) {
    console.error("sync_ingest unreachable", e);
    return json({ ok: false, error: "database_unreachable" }, 502);
  }

  if (!res.ok) {
    const detail = await res.text();
    console.error("sync_ingest failed", res.status, detail);
    return json({ ok: false, error: "database_error" }, 502);
  }

  const result = (await res.json()) as { ok: boolean; error?: string };
  if (!result.ok) {
    const status = result.error === "invalid_api_key" ? 401 : 409;
    return json(result, status);
  }
  return json(result);
};
