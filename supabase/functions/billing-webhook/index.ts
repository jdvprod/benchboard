// Supabase Edge Function: Stripe tells FloorCall when someone pays, renews, misses a payment or cancels, and this
// sets their team's or their own plan (billing_apply in schema.sql, version 45). It's the only thing that writes plans.
// Deploy: Dashboard → Edge Functions → Deploy a new function → Via Editor, name it "billing-webhook", paste this file,
//         and turn "Verify JWT" OFF for it (Stripe signs its messages instead; this checks that signature).
// In Stripe: Developers → Webhooks → Add endpoint: https://<project>.supabase.co/functions/v1/billing-webhook with
//         events customer.subscription.created, customer.subscription.updated, customer.subscription.deleted,
//         checkout.session.completed and invoice.paid. Copy its signing secret.
// Secrets: STRIPE_SECRET_KEY (as for "billing") and STRIPE_WEBHOOK_SECRET (whsec_…, from the endpoint above).
//
// Stripe can send an event twice or out of order, so each one only says "look again": this fetches the subscription as
// it is now and applies that, and remembers events it has handled.

const enc = new TextEncoder();

/** Whether a message really came from Stripe: its Stripe-Signature header ("t=…,v1=…") is an HMAC-SHA256 of
 * "t.body" with the endpoint's secret, made in the last 5 minutes. */
export async function verifySig(body: string, header: string | null, secret: string, now = Date.now()): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("=")) as [string, string][];
  const t = parts.find(([k]) => k === "t")?.[1], sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length || !/^\d+$/.test(t) || Math.abs(now / 1000 - +t) > 300) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${body}`)));
  const hex = [...mac].map((x) => x.toString(16).padStart(2, "0")).join("");
  return sigs.some((s) => s.length === hex.length && [...s].reduce((d, c, i) => d | (c.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}

/** What billing_apply needs from a Stripe subscription. Stripe moved the period end onto each item in 2025; either works. */
export function subToApply(sub: any) {
  const item = sub?.items?.data?.[0], end = sub?.current_period_end ?? item?.current_period_end, md = sub?.metadata || {};
  return {
    id: sub?.id, plan: md.plan, period: md.period || item?.price?.recurring?.interval || null, status: sub?.status,
    user_id: md.user_id || null, customer: typeof sub?.customer === "string" ? sub.customer : sub?.customer?.id || null,
    teams: String(md.teams || "").split(",").map((x: string) => x.trim()).filter(Boolean),
    quantity: item?.quantity ?? 1, period_end: typeof end === "number" ? new Date(end * 1000).toISOString() : null,
    cancel_at_end: !!sub?.cancel_at_period_end,
  };
}

/** The subscription an event is about, if it's one FloorCall cares about. */
export function subIdOf(evt: any): string | null {
  const o = evt?.data?.object;
  switch (evt?.type) {
    case "customer.subscription.created": case "customer.subscription.updated": case "customer.subscription.deleted": return o?.id || null;
    case "checkout.session.completed": return o?.mode === "subscription" ? (typeof o.subscription === "string" ? o.subscription : o.subscription?.id) || null : null;
    case "invoice.paid": return (typeof o?.subscription === "string" ? o.subscription : o?.subscription?.id) || o?.parent?.subscription_details?.subscription || null;
    default: return null;
  }
}

const env = (k: string): string => (globalThis as any).Deno?.env.get(k) || "";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const raw = await req.text();
  if (!(await verifySig(raw, req.headers.get("stripe-signature"), env("STRIPE_WEBHOOK_SECRET")))) return json(400, { error: "Bad signature." });
  let evt: any; try { evt = JSON.parse(raw); } catch { return json(400, { error: "Bad body." }); }
  const sid = subIdOf(evt);
  if (!sid) return json(200, { ignored: evt?.type });
  const URL_ = env("SUPABASE_URL"), SERVICE = env("SUPABASE_SERVICE_ROLE_KEY");
  const svc = (fn: string, body: unknown) => fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", body: JSON.stringify(body), headers: { apikey: SERVICE, authorization: "Bearer " + SERVICE, "content-type": "application/json" } });
  // look again: the subscription as it is now, whatever order the events came in
  const r = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(sid)}`, { headers: { authorization: "Bearer " + env("STRIPE_SECRET_KEY") } });
  if (!r.ok) return json(502, { error: "Couldn't read the subscription from Stripe." }); // Stripe will try again
  const sub = subToApply(await r.json());
  if (!sub.plan) return json(200, { ignored: "not a FloorCall plan" });
  const done = await svc("billing_apply", { sub });
  if (!done.ok) return json(500, { error: "Couldn't save the plan." }); // Stripe will try again
  await svc("billing_event_once", { eid: String(evt.id || "") }).catch(() => null);
  return json(200, { ok: true });
}

if ((globalThis as any).Deno) (globalThis as any).Deno.serve(handle);
