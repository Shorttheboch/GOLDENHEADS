// HEADS · Rescate Dorado — anonymous play metrics (v81)
// POST /api/m               one event or a small batch {e:[...]} from the game (src/game/39-metricas.js) -> Supabase table public.events
// GET  /api/admin/stats     ?range=today|7d|30d|all&platform=all|pc|touch, for the admin page (public/admin.html, /admin).
//                           Header x-admin-key must equal ADMIN_PASSWORD. Answers only totals (SQL function public.metrics_stats, supabase/schema.sql).
// Settings of the Worker (v85, Cloudflare; the same for the real site and every preview): SUPABASE_URL, SUPABASE_SECRET_KEY (sb_secret_...), ADMIN_PASSWORD.
// Previews (any host that is not in PROD_HOSTS: workers.dev, preview URLs; worker/index.ts) store their events as tests (test = true):
// they show only in the test count of /admin, never in the numbers (Netlify: Deploy Previews and branch deploys).
// Privacy: the IP is only used here, in memory, hashed with a random salt for the rate limit, and never stored. Country / region / city come from
// Cloudflare (request.cf: country, region, city; Netlify gave them in context.geo).
// Every field is whitelisted and clamped; anything else is dropped. Paths are relative (/api/...): no domain anywhere.
// v82b: events older than 2 years are deleted (public.metrics_prune(), supabase/v82b-apodos.sql), at most once a day per isolate, when the admin
// page asks for the stats. If that SQL has not been run yet, the stats still answer (the error is only logged).
// Cloudflare's rate limit binding (RL_METRICS in wrangler.jsonc: 60 a minute per IP, worker/index.ts) comes first, like Netlify's rule did.
import { createClient } from "@supabase/supabase-js";
import { createHash, timingSafeEqual } from "node:crypto";
import { buckets } from "./lib.ts";
import type { ApiCtx, Env, Geo } from "./lib.ts";

export const METRICS_PATHS = ["/api/m", "/api/admin/stats"];

const MAX_BODY = 16_000, MAX_EVENTS = 12;
const json = (data: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(data), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

// ---- rate limit, per isolate and in memory (worker/lib.ts; Cloudflare's binding in worker/index.ts covers all isolates of a data centre) ----
const bucket = buckets();

// ---- input cleaning: only these keys, these values, these ranges ----
const ID = /^[0-9a-f]{16,32}$/;
const oneOf = (v: unknown, list: string[]) => (typeof v === "string" && list.includes(v) ? v : null);
const int = (v: unknown, lo: number, hi: number) => {
  const n = Math.round(Number(v));
  return v === null || v === "" || typeof v === "boolean" || !Number.isFinite(n) ? null : Math.min(hi, Math.max(lo, n));
};
const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) || null : null);
const OS = ["ios", "android", "windows", "mac", "linux", "other"], BR = ["chrome", "safari", "firefox", "edge", "samsung", "opera", "other"];
// data fields by kind: [key, cleaner]
const DATA: Record<string, [string, (v: unknown) => unknown][]> = {
  visit: [
    ["scr", (v) => oneOf(v, ["phone", "tablet", "pc-s", "pc-m", "pc-l"])], ["blang", (v) => (typeof v === "string" && /^[a-z]{2}$/.test(v) ? v : null)],
    ["inst", bool], ["go", bool], ["ready", bool], ["consent", (v) => oneOf(v, ["yes", "no", "unset"])], ["load", (v) => int(v, 0, 600_000)],
    ["film", (v) => oneOf(v, ["none", "watched", "skipped", "error", "left", "black", "stuck", "left_black"])], ["filmS", (v) => int(v, 0, 120)],
    ["filmF", (v) => int(v, -1, 60000)], ["filmW", (v) => int(v, 0, 100)],   // v104: ms to the first picture (-1 none), times it waited for data
    // v99: the app whose browser the page is open in (Instagram, Facebook, TikTok, Threads, Messenger) and the app the player left to come here (public/navegador.js)
    ["iab", (v) => oneOf(v, ["ig", "fb", "tt", "th", "ms"])], ["nav", (v) => oneOf(v, ["ig", "fb", "tt", "th", "ms"])],
  ],
  end: [
    ["score", (v) => int(v, 0, 1e8)], ["combat", (v) => int(v, 0, 1e8)], ["cargo", (v) => int(v, 0, 1e8)], ["kills", (v) => int(v, 0, 1e5)],
    ["heads", (v) => int(v, 0, 1e5)], ["acc", (v) => int(v, 0, 100)], ["xp", (v) => int(v, 0, 999)], ["eggs", (v) => int(v, 0, 999)],
    ["eggsK", (v) => int(v, 0, 999)], ["spit", (v) => int(v, 0, 999)], ["inc", (v) => int(v, 0, 999)], ["rep", (v) => int(v, 0, 1e5)],
    ["q", (v) => int(v, 0, 9)], ["qMax", (v) => int(v, 0, 9)], ["fps", (v) => int(v, 0, 1000)], ["r0", (v) => int(v, 1, 999)],
    ["rt", (v) => (Array.isArray(v) ? v.slice(0, 60).map((x) => int(x, 0, 36_000) ?? 0) : null)],
    ["tut", (v) => oneOf(v, ["skip", "done", "before", "none"])], ["tutStep", (v) => int(v, 1, 9)],
  ],
  quit: [["score", (v) => int(v, 0, 1e8)]],
  error: [["msg", (v) => str(v, 200)], ["at", (v) => str(v, 120)], ["n", (v) => int(v, 1, 999)]],
};
const decode = (s: unknown) => { if (typeof s !== "string" || !s) return null; try { return decodeURIComponent(s); } catch { return s; } };

function clean(e: any, geo: Geo | undefined, preview: boolean) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  const kind = oneOf(e.kind, ["visit", "end", "quit", "error"]);
  if (!kind || typeof e.sid !== "string" || !ID.test(e.sid)) return null;
  const data: Record<string, unknown> = {};
  for (const [k, f] of DATA[kind]) { const v = f(e[k]); if (v !== null && v !== undefined) data[k] = v; }
  if (kind === "error" && !data.msg) return null;
  const play = kind === "end" || kind === "quit";
  return {
    kind, session_id: e.sid, player_id: typeof e.pid === "string" && ID.test(e.pid) ? e.pid : null,
    version: typeof e.ver === "string" && /^v\d{1,4}$/.test(e.ver) ? e.ver : "v?", test: e.test === true || preview,
    platform: oneOf(e.plat, ["pc", "touch"]), os: oneOf(e.os, OS) ?? "other", browser: oneOf(e.br, BR) ?? "other", lang: oneOf(e.lang, ["es", "en"]),
    game: play ? int(e.game, 1, 999) : null, round: play ? int(e.round, 1, 999) : null, secs: play ? int(e.secs, 0, 86_400) : null,
    cause: kind === "end" ? oneOf(e.cause, ["dead", "ship", "cargo"]) : null,
    country: str(geo?.country, 2), region: str(decode(geo?.region), 80), city: str(decode(geo?.city), 80),
    data,
  };
}

// ---- Supabase (server side only, secret key) ----
let DB: ReturnType<typeof createClient> | null = null, DBK = "";
function db(env: Env) {
  const url = env.SUPABASE_URL, key = env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  if (!DB || DBK !== url + "\n" + key) { // one client per isolate (made again only if the settings change)
    DB = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
    DBK = url + "\n" + key;
  }
  return DB;
}

const sha = (s: string) => createHash("sha256").update(s).digest();
let PRUNED = 0; // when metrics_prune last ran in this isolate
const RANGES = ["today", "7d", "30d", "all"], PLATS = ["all", "pc", "touch"];

export async function metrics(req: Request, c: ApiCtx): Promise<Response> {
  const path = new URL(req.url).pathname, ip = c.ip || "", env = c.env;
  try {
    if (path === "/api/m") {
      if (req.method !== "POST") return json({ error: "método no permitido" }, 405);
      if (++bucket("m:", ip, 60_000).n > 30) return json({ error: "demasiadas peticiones" }, 429);
      const text = await req.text(); // sendBeacon sends text/plain, fetch application/json: both are JSON text
      if (text.length > MAX_BODY) return json({ error: "demasiado grande" }, 413);
      let body: any;
      try { body = JSON.parse(text); } catch { return json({ error: "datos no válidos" }, 400); }
      const list = Array.isArray(body?.e) ? body.e : [body];
      const rows = list.slice(0, MAX_EVENTS).map((e: unknown) => clean(e, c.geo, c.preview)).filter(Boolean);
      if (!rows.length) return json({ error: "datos no válidos" }, 400);
      const sb = db(env);
      if (!sb) return json({ error: "métricas no configuradas" }, 503);
      const { error } = await sb.from("events").insert(rows);
      if (error) { console.error("metrics insert", error.message); return json({ error: "no se pudo guardar" }, 500); }
      return json(null, 204);
    }

    if (path === "/api/admin/stats") {
      if (req.method !== "GET") return json({ error: "método no permitido" }, 405);
      const pass = env.ADMIN_PASSWORD;
      if (!pass) return json({ error: "admin no configurado" }, 503);
      const fails = bucket("a:", ip, 15 * 60_000); // 8 wrong passwords from one IP = 15 minutes out
      if (fails.n >= 8) return json({ error: "demasiados intentos, espera unos minutos" }, 429);
      const given = req.headers.get("x-admin-key") || "";
      if (!timingSafeEqual(sha(given), sha(pass))) { fails.n++; return json({ error: "contraseña incorrecta" }, 401); }
      const q = new URL(req.url).searchParams;
      const range = oneOf(q.get("range"), RANGES) ?? "7d", platform = oneOf(q.get("platform"), PLATS) ?? "all";
      const sb = db(env);
      if (!sb) return json({ error: "métricas no configuradas" }, 503);
      if (Date.now() - PRUNED > 86_400_000) { // the privacy page promises 2 years at most
        PRUNED = Date.now();
        try { const pr = await sb.rpc("metrics_prune", {}); if (pr.error) console.error("metrics prune", pr.error.message); else if (typeof pr.data === "number" && pr.data > 0) console.log("metrics prune: deleted", pr.data); }
        catch (e) { console.error("metrics prune", e); }
      }
      const { data, error } = await sb.rpc("metrics_stats", { p_range: range, p_platform: platform });
      if (error || !data || typeof data !== "object") { console.error("metrics stats", error?.message); return json({ error: "no se pudieron leer las métricas" }, 500); }
      return json({ range, platform, at: new Date().toISOString(), ...data });
    }
    return json({ error: "no encontrado" }, 404);
  } catch (err) {
    console.error("metrics error", err);
    return json({ error: "métricas no disponibles" }, 500);
  }
}
