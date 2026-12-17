// Supabase Edge Function: AI for signed-in coaches, so nobody needs their own key.
// Deploy: supabase functions deploy ai   (or paste into Dashboard → Edge Functions → New function "ai")
//
// Which AI answers is a setting (Edge Function Secrets), so FloorCall isn't tied to one company:
//   AI_PROVIDER = anthropic (default) | openai | local
//   anthropic: ANTHROPIC_API_KEY
//   openai:    OPENAI_API_KEY (default model gpt-6.3-astra)
//   local:     AI_BASE_URL, your own model behind any OpenAI-compatible server (Ollama, vLLM, LM Studio, llama.cpp),
//              e.g. https://ai.example.com/v1 ; AI_API_KEY if your server wants one; AI_MODEL is required
//   Optional for any provider: AI_MODEL (everyday), AI_MODEL_FAST (quick jobs), AI_MODEL_BEST (hardest jobs).
// The app always sends and gets the same shape; this function translates.
// Optional: AI_DAILY_LIMIT (default 40 requests per coach per day). An admin can give one account its own limit
// (Admin → AI access), stored in public.ai_grants.
// Supabase provides SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.

const MODELS = new Set(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"]);
type Tier = "fast" | "default" | "best";
const tierOf = (model: string): Tier => (/haiku/.test(model) ? "fast" : /opus/.test(model) ? "best" : "default");

export interface Img { media_type: string; data: string }
export interface Provider { name: string; label: string; url: string; headers: Record<string, string>; body: unknown; parse: (out: any) => { text: string; truncated: boolean } }
export type Env = (k: string) => string | undefined;

/** The request for the configured AI, or why it can't be made. */
export function provider(env: Env, model: string, prompt: string, images: Img[], maxTokens: number): Provider | { error: string } {
  const kind = (env("AI_PROVIDER") || "anthropic").toLowerCase().trim(), tier = tierOf(model);
  const pick = (dflt: string) => (tier === "fast" ? env("AI_MODEL_FAST") : tier === "best" ? env("AI_MODEL_BEST") : undefined) || env("AI_MODEL") || dflt;
  if (kind === "anthropic") {
    const key = env("ANTHROPIC_API_KEY"); if (!key) return { error: "AI isn't set up on the server yet." };
    const content = images.length ? [...images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.media_type, data: im.data } })), { type: "text", text: prompt }] : prompt;
    return { name: "anthropic", label: "Claude", url: "https://api.anthropic.com/v1/messages", headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: { model: pick(model || "claude-sonnet-5-5"), max_tokens: maxTokens, messages: [{ role: "user", content }] },
      parse: (o) => ({ text: (o?.content || []).filter((x: any) => x.type === "text").map((x: any) => x.text).join(""), truncated: o?.stop_reason === "max_tokens" }) };
  }
  if (kind === "openai") {
    const key = env("OPENAI_API_KEY"); if (!key) return { error: "AI isn't set up on the server yet." };
    const content = [...images.map((im) => ({ type: "input_image", image_url: `data:${im.media_type};base64,${im.data}` })), { type: "input_text", text: prompt }];
    return { name: "openai", label: "the AI", url: (env("AI_BASE_URL") || "https://api.openai.com/v1").replace(/\/$/, "") + "/responses", headers: { authorization: "Bearer " + key },
      body: { model: pick("gpt-6.3-astra"), max_output_tokens: maxTokens, input: [{ role: "user", content }] },
      parse: (o) => ({ text: typeof o?.output_text === "string" ? o.output_text : (o?.output || []).flatMap((x: any) => x?.content || []).filter((c: any) => c?.type === "output_text").map((c: any) => c.text).join(""), truncated: o?.status === "incomplete" && o?.incomplete_details?.reason === "max_output_tokens" }) };
  }
  if (kind === "local") {
    const base = env("AI_BASE_URL"), m = pick("");
    if (!base || !m) return { error: "AI isn't set up on the server yet: AI_PROVIDER is local, so add AI_BASE_URL and AI_MODEL." };
    if (!/^https:\/\//.test(base)) return { error: "AI_BASE_URL has to start with https:// (Supabase runs in the cloud, so it needs your server's public address)." };
    const content = [...images.map((im) => ({ type: "image_url", image_url: { url: `data:${im.media_type};base64,${im.data}` } })), { type: "text", text: prompt }];
    const key = env("AI_API_KEY");
    return { name: "local", label: "your AI server", url: base.replace(/\/$/, "") + "/chat/completions", headers: key ? { authorization: "Bearer " + key } : {},
      body: { model: m, max_tokens: maxTokens, messages: [{ role: "user", content: images.length ? content : prompt }] },
      parse: (o) => ({ text: o?.choices?.[0]?.message?.content || "", truncated: o?.choices?.[0]?.finish_reason === "length" }) };
  }
  return { error: `AI_PROVIDER "${kind}" isn't one FloorCall knows. Use anthropic, openai or local.` };
}

/** The answer in the one shape the app reads (Claude's), whichever AI wrote it. */
export const shaped = (text: string, truncated: boolean) => ({ content: [{ type: "text", text }], stop_reason: truncated ? "max_tokens" : "end_turn" });

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

export async function handle(req: Request): Promise<Response> {
  const Deno = (globalThis as any).Deno, env: Env = (k) => Deno.env.get(k);
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const ready = provider(env, "", "x", [], 100);
  if ("error" in ready) return json(503, { error: ready.error });

  // who is calling: Supabase Auth checks the sign-in token itself, so this works with "Verify JWT" on or off
  // (projects on the new API keys need it off; the gateway can't check their tokens)
  const auth = req.headers.get("authorization") || "";
  const base = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  const who = auth.startsWith("Bearer ") ? await fetch(`${base}/auth/v1/user`, { headers: { apikey: anon, authorization: auth } }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
  const uid: string = who?.id || "";
  if (!uid) return json(403, { error: "Sign in to use AI features." });

  let body: any;
  try { body = await req.json(); } catch { return json(400, { error: "Bad request." }); }
  if (body?.ping) return json(200, { ok: true, provider: ready.name, model: (ready.body as any).model || undefined }); // setup check from the app's Settings; no AI call
  const model = MODELS.has(body?.model) ? body.model : "claude-sonnet-5-5";
  const prompt = String(body?.prompt || "").slice(0, 60000);
  if (!prompt) return json(400, { error: "Nothing to ask." });
  const maxTokens = Math.min(2000, Math.max(100, +body?.max_tokens || 1800));
  // pictures (the film reader's jersey sheets): up to 4 JPEG/PNG, each under 1.5 MB of base64
  // a question about pictures is never sent without them: one bad picture turns the whole request away
  const raw: any[] = Array.isArray(body?.images) ? body.images : [];
  const okImage = (im: any) => (im?.media_type === "image/jpeg" || im?.media_type === "image/png") && typeof im?.data === "string" && im.data.length > 100 && im.data.length < 1_500_000 && /^[A-Za-z0-9+/]+={0,2}$/.test(im.data);
  if (raw.length > 4 || !raw.every(okImage)) return json(400, { error: "Up to 4 pictures, each a JPEG or PNG under about 1 MB." });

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

  const P = provider(env, model, prompt, raw, maxTokens);
  if ("error" in P) return json(503, { error: P.error });
  const res = await fetch(P.url, { method: "POST", headers: { "content-type": "application/json", ...P.headers }, body: JSON.stringify(P.body) }).catch(() => null);
  if (!res) return json(502, { error: `Couldn't reach ${P.label}.` });
  const out = await res.json().catch(() => null);
  if (!res.ok) return json(res.status === 429 ? 429 : 502, { error: out?.error?.message || `${P.label[0].toUpperCase() + P.label.slice(1)} couldn't finish that.` });
  const { text, truncated } = P.parse(out);
  if (!text.trim()) return json(502, { error: `${P.label[0].toUpperCase() + P.label.slice(1)} sent back an empty answer.` });
  return json(200, shaped(text, truncated));
}

if ((globalThis as any).Deno?.serve) (globalThis as any).Deno.serve(handle);
