// Supabase Edge Function: parent livestreams on FloorCall Live, through Cloudflare Stream (WebRTC: WHIP to go live,
// WHEP to watch; nothing is recorded).
// Deploy: Dashboard → Edge Functions → Deploy a new function → Via Editor, name it "stream", paste this file.
// Secrets (Edge Functions → Secrets): CF_ACCOUNT_ID (your Cloudflare account ID) and CF_STREAM_TOKEN (a Cloudflare API
//         token with the "Stream: Edit" permission). Supabase provides SUPABASE_URL, SUPABASE_ANON_KEY and
//         SUPABASE_SERVICE_ROLE_KEY.
// Who may do what is decided in the database (stream_check, stream_stop in supabase/schema.sql, version 43 or later); this
// function only opens and closes streams at Cloudflare.
//
// Actions (POST JSON, signed in):
//   { action: "start", code, match_id } → { id, whip } a stream for this match (the caller must be allowed to stream)
//   { action: "stop", id }              → {} the person streaming, or one of the team's coaches
//   { ping: true }                      → { ok } whether the secrets are set

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const URL_ = Deno.env.get("SUPABASE_URL")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const ACC = Deno.env.get("CF_ACCOUNT_ID"), TOKEN = Deno.env.get("CF_STREAM_TOKEN");
const svc = { apikey: SERVICE, authorization: "Bearer " + SERVICE, "content-type": "application/json" };
const rest = (path: string, init: RequestInit = {}) => fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...svc, ...(init.headers || {}) } });
const cf = (path: string, init: RequestInit = {}) => fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/stream/${path}`, { ...init, headers: { authorization: "Bearer " + TOKEN, "content-type": "application/json", ...(init.headers || {}) } });
/** Run a database function as the person calling (their own sign-in decides what they may do). */
const asUser = (req: Request, fn: string, body: unknown) => fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(body), headers: { apikey: ANON, authorization: req.headers.get("authorization") || "", "content-type": "application/json" } });

/** Close streams whose phones stopped checking in, and streams a coach stopped, at Cloudflare too. */
async function sweep() {
  const old = await rest(`stream_sessions?select=id,input_uid&or=(ended_at.not.is.null,alive_at.lt.${new Date(Date.now() - 120_000).toISOString()})&input_uid=neq.closed&limit=20`).then((r) => r.json()).catch(() => []);
  for (const s of Array.isArray(old) ? old : []) {
    await cf(`live_inputs/${s.input_uid}`, { method: "DELETE" }).catch(() => null);
    await rest(`stream_sessions?id=eq.${s.id}`, { method: "PATCH", body: JSON.stringify({ input_uid: "closed", ended_at: new Date().toISOString() }) });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  let b: any; try { b = await req.json(); } catch { return json(400, { error: "Bad request." }); }
  if (!ACC || !TOKEN) return json(503, { error: "Livestreaming isn't set up on the server yet." });
  if (b.ping) return json(200, { ok: true });
  const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON, authorization: req.headers.get("authorization") || "" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!who?.id) return json(401, { error: "Sign in to stream." });

  if (b.action === "start") {
    const code = String(b.code || "").toUpperCase().trim(), mid = String(b.match_id || "");
    if (!/^[A-Z0-9]{4,12}$/.test(code) || !mid) return json(400, { error: "Bad request." });
    await sweep();
    const ck = await asUser(req, "stream_check", { code, mid }).then((r) => r.json()).catch(() => null);
    if (!ck?.ok) return json(404, { error: "That team code doesn't match a team." });
    if (ck.stream !== "ok") return json(403, { error: { off: "The coaches turned livestreams off for this team.", full: "This team's livestream minutes are used up for the month.", taken: "Someone is already streaming this match.", guardian: "Ask the coaches to approve you to stream.", adult: "Streaming is for adults.", blocked: "This account can't stream.", "sign-in": "Sign in to stream." }[ck.stream as string] || "You can't stream this match.", why: ck.stream });
    const team = ck.team;
    const made = await cf("live_inputs", { method: "POST", body: JSON.stringify({ meta: { name: `FloorCall ${team} ${mid}`.slice(0, 120) }, recording: { mode: "off" } }) }).then((r) => r.json()).catch(() => null);
    const inp = made?.result;
    if (!inp?.uid || !inp.webRTC?.url || !inp.webRTCPlayback?.url) return json(502, { error: "Cloudflare didn't open the stream. Try again in a minute." });
    const row = await rest("stream_sessions", { method: "POST", headers: { prefer: "return=representation" }, body: JSON.stringify({ team_id: team, match_id: mid, user_id: who.id, input_uid: inp.uid, whep: inp.webRTCPlayback.url }) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const id = row?.[0]?.id;
    // a stream FloorCall can't keep track of (count, stop, sweep) is closed at once rather than left running
    if (!id) { await cf(`live_inputs/${inp.uid}`, { method: "DELETE" }).catch(() => null); return json(503, { error: "The stream couldn't be saved. The server needs the latest database setup (schema.sql)." }); }
    return json(200, { id, whip: inp.webRTC.url });
  }

  if (b.action === "stop") {
    const r = await asUser(req, "stream_stop", { sid: b.id });
    if (!r.ok) return json(403, { error: "Only the person streaming or the team's coaches can stop it." });
    await sweep();
    return json(200, {});
  }
  return json(400, { error: "Unknown action." });
});
