import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { checkoutFields, form, safeBack, withNote } from "../supabase/functions/billing/index";
import { subIdOf, subToApply, verifySig } from "../supabase/functions/billing-webhook/index";

const sign = (body: string, secret: string, t: number) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

test("only messages Stripe signed in the last 5 minutes are believed", async () => {
  const body = '{"id":"evt_1"}', now = 1_800_000_000_000, t = now / 1000;
  assert.equal(await verifySig(body, sign(body, "whsec_a", t), "whsec_a", now), true);
  assert.equal(await verifySig(body, sign(body, "whsec_b", t), "whsec_a", now), false, "wrong secret");
  assert.equal(await verifySig(body + " ", sign(body, "whsec_a", t), "whsec_a", now), false, "changed body");
  assert.equal(await verifySig(body, sign(body, "whsec_a", t - 600), "whsec_a", now), false, "too old: a replay");
  assert.equal(await verifySig(body, `v0=abc,${sign(body, "whsec_a", t)}`, "whsec_a", now), true, "other schemes are ignored");
  assert.equal(await verifySig(body, null, "whsec_a", now), false);
  assert.equal(await verifySig(body, sign(body, "", t), "", now), false, "no secret set: nothing is believed");
});

test("a Stripe subscription becomes a FloorCall plan: teams, buyer, period end (old and new Stripe shapes)", () => {
  const base = { id: "sub_1", status: "active", customer: "cus_1", cancel_at_period_end: true, metadata: { plan: "club", period: "year", user_id: "u1", teams: "t1, t2,t3,t4" } };
  const old = subToApply({ ...base, current_period_end: 1_900_000_000, items: { data: [{ quantity: 4 }] } });
  assert.deepEqual(old, { id: "sub_1", plan: "club", period: "year", status: "active", user_id: "u1", customer: "cus_1", teams: ["t1", "t2", "t3", "t4"], quantity: 4, period_end: new Date(1_900_000_000_000).toISOString(), cancel_at_end: true });
  const now = subToApply({ ...base, items: { data: [{ quantity: 4, current_period_end: 1_900_000_000 }] } });
  assert.equal(now.period_end, old.period_end);
  assert.equal(subToApply({ id: "sub_2", status: "active", metadata: {} }).plan, undefined, "not one of ours");
});

test("which subscription an event is about", () => {
  assert.equal(subIdOf({ type: "customer.subscription.deleted", data: { object: { id: "sub_1" } } }), "sub_1");
  assert.equal(subIdOf({ type: "checkout.session.completed", data: { object: { mode: "subscription", subscription: "sub_2" } } }), "sub_2");
  assert.equal(subIdOf({ type: "checkout.session.completed", data: { object: { mode: "payment" } } }), null);
  assert.equal(subIdOf({ type: "invoice.paid", data: { object: { parent: { subscription_details: { subscription: "sub_3" } } } } }), "sub_3");
  assert.equal(subIdOf({ type: "charge.refunded", data: { object: {} } }), null);
});

test("checkout: FloorCall's own sites only, a note on the way back, a Club plan charged per team", () => {
  assert.equal(safeBack("https://evil.example/x"), null);
  assert.equal(safeBack("https://getfloorcall.com.evil.example/"), null);
  assert.equal(safeBack("http://app.getfloorcall.com/"), null, "https only");
  assert.ok(safeBack("https://app.getfloorcall.com/#/settings"));
  assert.equal(withNote("https://app.getfloorcall.com/#/settings", "done"), "https://app.getfloorcall.com/?billing=done#/settings");
  const f = form(checkoutFields({ customer: "cus_1", price: "price_c", plan: "club", period: "year", teams: ["a", "b", "c", "d"], uid: "u1", back: "https://app.getfloorcall.com/", tax: false }));
  assert.equal(f.get("line_items[0][quantity]"), "4");
  assert.equal(f.get("subscription_data[metadata][teams]"), "a,b,c,d");
  assert.equal(f.get("mode"), "subscription");
  assert.equal(f.get("automatic_tax[enabled]"), null);
  const g = form(checkoutFields({ customer: "cus_1", price: "price_t", plan: "team", period: "month", teams: ["a"], uid: "u1", back: "https://app.getfloorcall.com/", tax: true }));
  assert.equal(g.get("line_items[0][quantity]"), "1");
  assert.equal(g.get("automatic_tax[enabled]"), "true");
});
