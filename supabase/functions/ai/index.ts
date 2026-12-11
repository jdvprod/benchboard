// Supabase Edge Function: AI for signed-in coaches, so nobody needs their own Anthropic key.
// Deploy: supabase functions deploy ai   (or paste into Dashboard → Edge Functions → New function "ai")
// Secret:  supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
// Optional: AI_DAILY_LIMIT (default 40 requests per coach per day). An admin can give one account its own limit
// (Admin → AI access), stored in public.ai_grants.
// Supabase verifies the caller's JWT before this runs, and provides SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.

const MODELS = new Set(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"]);
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json(503, { error: "AI isn't set up on the server yet." });

  // who is calling: Supabase Auth checks the sign-in token itself, so this works with "Verify JWT" on or off
  // (projects on the new API keys need it off; the gateway can't check their tokens)
  const auth = req.headers.get("authorization") || "";
  const base = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  const who = auth.startsWith("Bearer ") ? await fetch(`${base}/auth/v1/user`, { headers: { apikey: anon, authorization: auth } }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
  const uid: string = who?.id || "";
  if (!uid) return json(403, { error: "Sign in to use AI features." });

  let body: any;
  try { body = await req.json(); } catch { return json(400, { error: "Bad request." }); }
  if (body?.ping) return json(200, { ok: true }); // setup check from the app's Settings; no Claude call
  const model = MODELS.has(body?.model) ? body.model : "claude-sonnet-5-5";
  const prompt = String(body?.prompt || "").slice(0, 60000);
  if (!prompt) return json(400, { error: "Nothing to ask." });
  const maxTokens = Math.min(2000, Math.max(100, +body?.max_tokens || 1800));
  // pictures (the film reader's jersey sheets): up to 4 JPEG/PNG, each under 1.5 MB of base64
  // a question about pictures is never sent without them: one bad picture turns the whole request away
  const raw: any[] = Array.isArray(body?.images) ? body.images : [];
  const okImage = (im: any) => (im?.media_type === "image/jpeg" || im?.media_type === "image/png") && typeof im?.data === "string" && im.data.length > 100 && im.data.length < 1_500_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(im.data);
  if (raw.length > 4 || !raw.every(okImage)) return json(400, { error: "Up to 4 pictures, each a JPEG or PNG under about 1 MB." });
  const images = raw.map((im) => ({ type: "image", source: { type: "base64", media_type: im.media_type, data: im.data } }));
  const content = images.length ? [...images, { type: "text", text: prompt }] : prompt;

  // daily limit per coach
  const url = Deno.env.get("SUPABASE_URL")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const h = { apikey: service, authorization: "Bearer " + service, "content-type": "application/json" };
  const rpc = (name: string) => fetch(`${url}/rest/v1/rpc/${name}`, { method: "POST", headers: h, body: JSON.stringify({ uid }) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if ((await rpc("is_blocked")) === true) return json(403, { error: "This account can't use AI features." });
  const own = await fetch(`${url}/rest/v1/rpc/ai_limit_for`, { method: "POST", headers: h, body: JSON.stringify({ uid }) }).then((r) => (r.ok ? r.json() : -1)).catch(() => -1);
  const limit = +own >= 0 ? +own : +(Deno.env.get("AI_DAILY_LIMIT") || 40);
  if (limit === 0) return json(403, { error: "AI features are off for this account." });
  // count before calling Claude; if the count can't be kept, don't call (no uncounted spending)
  const used = await rpc("ai_bump");
  if (typeof used !== "number") return json(503, { error: "AI usage couldn't be counted. The server needs the latest database setup (schema.sql)." });
  if (used > limit) return json(429, { error: `You've used today's ${limit} AI requests. They reset tomorrow. Need more? Ask us from the Help page.` });

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: "user", content }] }),
  }).catch(() => null);
  if (!res) return json(502, { error: "Couldn't reach Claude." });
  const out = await res.json().catch(() => null);
  if (!res.ok) return json(res.status === 429 ? 429 : 502, { error: out?.error?.message || "Claude couldn't finish that." });
  return json(200, { content: out.content, stop_reason: out.stop_reason });
});
