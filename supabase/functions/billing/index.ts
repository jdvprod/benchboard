// Supabase Edge Function: plans and billing through Stripe. Built now; nobody is charged until the app's BILLING flag
// is on and the Stripe secrets are set. Deploy: Dashboard → Edge Functions → Deploy a new function → Via Editor, name
// it "billing", paste this file.
// Secrets (Edge Functions → Secrets):
//   STRIPE_SECRET_KEY  the Stripe secret key (sk_live_… or, to test, sk_test_…). Never put it anywhere else.
//   STRIPE_PRICES      JSON from plan to Stripe price ID, e.g. {"team_year":"price_…","team_month":"price_…",
//                      "club_year":"price_…","player_month":"price_…","player_year":"price_…","trainer_month":"price_…","trainer_year":"price_…"}
//   STRIPE_TAX         "on" to have Stripe Tax add sales tax at checkout (turn Stripe Tax on in Stripe first). Optional.
// Supabase provides SUPABASE_URL, SUPABASE_ANON_KEY (or SUPABASE_PUBLISHABLE_KEY) and SUPABASE_SERVICE_ROLE_KEY.
// Who may buy what is decided in the database (billing_can_buy, schema.sql version 45); plans are only ever written
// by the billing-webhook function from what Stripe says.
//
// Actions (POST JSON, signed in):
//   { action: "checkout", plan, period, teams, back } → { url } Stripe Checkout for a new subscription
//   { action: "portal", back }                       → { url } Stripe's page to change card, plan or cancel
//   { ping: true }                                   → { ok, prices } whether the secrets are set

export type Plan = "team" | "club" | "player" | "trainer";
export type Period = "month" | "year";
const PLANS: Plan[] = ["team", "club", "player", "trainer"];

/** Stripe takes form fields, with nested ones as a[b][c]. */
export function form(o: Record<string, unknown>, pre = "", out = new URLSearchParams()): URLSearchParams {
  for (const [k, v] of Object.entries(o)) {
    if (v == null) continue;
    const key = pre ? `${pre}[${k}]` : k;
    if (typeof v === "object") form(v as Record<string, unknown>, key, out); else out.append(key, String(v));
  }
  return out;
}

/** Where Stripe may send people back to: FloorCall's own sites only (so a link can't bounce a payer elsewhere). */
export function safeBack(u: unknown): string | null {
  try {
    const x = new URL(String(u));
    const host = x.hostname;
    if (x.protocol !== "https:" && !(x.protocol === "http:" && (host === "localhost" || host === "127.0.0.1"))) return null;
    if (!(host === "getfloorcall.com" || host.endsWith(".getfloorcall.com") || host === "localhost" || host === "127.0.0.1")) return null;
    return x.href;
  } catch { return null; }
}
/** The return address with a note on how it went, before any #route so the app can read it. */
export function withNote(back: string, note: string): string {
  const x = new URL(back); x.searchParams.set("billing", note); return x.href;
}

/** The checkout request Stripe gets: one subscription, the team list and buyer kept on it for the webhook. */
export function checkoutFields(o: { customer: string; price: string; plan: Plan; period: Period; teams: string[]; uid: string; back: string; tax: boolean }) {
  return {
    mode: "subscription", customer: o.customer, client_reference_id: o.uid,
    line_items: { 0: { price: o.price, quantity: o.plan === "club" ? o.teams.length : 1 } },
    success_url: withNote(o.back, "done"), cancel_url: withNote(o.back, "cancel"),
    allow_promotion_codes: "true",
    subscription_data: { metadata: { user_id: o.uid, plan: o.plan, period: o.period, teams: o.teams.join(",") } },
    ...(o.tax ? { automatic_tax: { enabled: "true" }, customer_update: { address: "auto" } } : {}),
  };
}

const env = (k: string): string => (globalThis as any).Deno?.env.get(k) || "";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  let b: any; try { b = await req.json(); } catch { return json(400, { error: "Bad request." }); }
  const KEY = env("STRIPE_SECRET_KEY");
  let prices: Record<string, string> = {}; try { prices = JSON.parse(env("STRIPE_PRICES") || "{}"); } catch { /* checked below */ }
  if (!KEY || !Object.keys(prices).length) return json(503, { error: "Plans aren't open yet." });
  if (b?.ping) return json(200, { ok: true, prices: Object.keys(prices).sort() });

  const URL_ = env("SUPABASE_URL"), SERVICE = env("SUPABASE_SERVICE_ROLE_KEY"), ANON = env("SUPABASE_ANON_KEY") || env("SUPABASE_PUBLISHABLE_KEY");
  const auth = req.headers.get("authorization") || "";
  const svc = (fn: string, body: unknown) => fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(body), headers: { apikey: SERVICE, authorization: "Bearer " + SERVICE, "content-type": "application/json" } }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(fn))));
  const asUser = (fn: string, body: unknown) => fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(body), headers: { apikey: ANON, authorization: auth, "content-type": "application/json" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const stripe = (path: string, fields?: Record<string, unknown>) => fetch(`https://api.stripe.com/v1/${path}`, { method: fields ? "POST" : "GET", headers: { authorization: "Bearer " + KEY, "content-type": "application/x-www-form-urlencoded" }, body: fields ? form(fields) : undefined }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }));
  const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON, authorization: auth } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!who?.id) return json(401, { error: "Sign in first." });
  const back = safeBack(b?.back);
  if (!back) return json(400, { error: "Bad return address." });

  if (b.action === "checkout") {
    const plan = b.plan as Plan, period = (b.period === "month" ? "month" : "year") as Period;
    const teams: string[] = Array.isArray(b.teams) ? b.teams.map(String).slice(0, 60) : [];
    const price = prices[`${plan}_${period}`];
    if (!PLANS.includes(plan) || !price) return json(400, { error: "That plan isn't offered." });
    const ok = await asUser("billing_can_buy", { pl: plan, ts: plan === "team" || plan === "club" ? teams : [] });
    if (!ok?.ok) return json(403, { error: ({ "sign-in": "Sign in first.", blocked: "This account can't buy a plan.", adult: "A parent or guardian needs to buy plans.", teams: plan === "club" ? "A Club plan is for 4 teams or more." : "Pick one team for a Team plan.", coach: "Only a team's coaches can buy its plan.", covered: "That's already paid for." } as Record<string, string>)[ok?.why] || "You can't buy that plan." });
    let customer: string | null = await svc("billing_customer", { uid: who.id }).catch(() => null);
    if (!customer) {
      const c = await stripe("customers", { email: ok.email || who.email, metadata: { user_id: who.id } });
      if (!c.ok || !c.body?.id) return json(502, { error: "Stripe didn't answer. Try again in a minute." });
      customer = c.body.id as string;
      await svc("billing_customer_set", { uid: who.id, cust: customer }).catch(() => null);
      customer = (await svc("billing_customer", { uid: who.id }).catch(() => null)) || customer; // two tabs at once: keep the first
    }
    const s = await stripe("checkout/sessions", checkoutFields({ customer: customer as string, price, plan, period, teams: plan === "team" || plan === "club" ? teams : [], uid: who.id, back, tax: env("STRIPE_TAX") === "on" }));
    if (!s.ok || !s.body?.url) return json(502, { error: s.body?.error?.message || "Stripe couldn't open checkout." });
    return json(200, { url: s.body.url });
  }

  if (b.action === "portal") {
    const customer = await svc("billing_customer", { uid: who.id }).catch(() => null);
    if (!customer) return json(404, { error: "There's no billing on this account yet." });
    const s = await stripe("billing_portal/sessions", { customer, return_url: back });
    if (!s.ok || !s.body?.url) return json(502, { error: s.body?.error?.message || "Stripe couldn't open billing." });
    return json(200, { url: s.body.url });
  }
  return json(400, { error: "Unknown action." });
}

if ((globalThis as any).Deno) (globalThis as any).Deno.serve(handle);
