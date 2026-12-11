/** Plans, as the server knows them. Stripe is the record of who paid; the billing-webhook function writes plans into the
 * database, and the app only ever reads them (my_billing). A team record can't carry its own plan: anyone who can
 * edit a team could have written one. Kept on this device per account, so a plan still counts offline. */
import { useEffect, useState } from "react";
import { cloudAvailable, currentUser, fn, rpc } from "../cloud/client";
import type { Plan } from "./flags";

export type Period = "month" | "year";
export interface Billing {
  user: string; at: number; customer: boolean;
  teams: { team: string; plan: "team" | "club"; until: string }[];
  me: { plan: "player" | "trainer"; until: string }[];
  subs: { plan: Plan; period: Period | null; status: string; until: string | null; cancel: boolean; quantity: number; teams: string[] }[];
}
const KEY = "fc-billing";
const read = (): Billing | null => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
let cur: Billing | null = read();
const subs = new Set<() => void>();
const mine = () => (cur && cur.user === currentUser()?.id ? cur : null); // another account signed in on this device sees nothing of this one

export const billing = () => mine();
export const teamPlan = (teamId: string) => mine()?.teams.find((x) => x.team === teamId) || null;
export const personPlan = (p: "player" | "trainer") => mine()?.me.find((x) => x.plan === p) || null;

export async function refreshBilling(): Promise<Billing | null> {
  const u = currentUser();
  if (!cloudAvailable() || !u) return null;
  const b = await rpc("my_billing", {});
  cur = { user: u.id, at: Date.now(), customer: !!b?.customer, teams: b?.teams || [], me: b?.me || [], subs: b?.subs || [] };
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* private mode */ }
  subs.forEach((f) => f());
  return cur;
}
/** Look again if what this device knows is older than `ms` (on opening the app, at most every few hours). */
export const refreshIfOld = (ms = 6 * 3600e3) => { const b = mine(); if (!b || Date.now() - b.at > ms) refreshBilling().catch(() => {}); };

export function useBilling(): Billing | null {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return mine();
}

/** Where Stripe sends the payer back: this app's Settings. */
const back = () => location.origin + location.pathname + "#/settings";
/** Stripe Checkout for a plan; the browser goes to Stripe and comes back to Settings. */
export async function checkout(plan: Plan, period: Period, teams: string[]): Promise<void> {
  const r = await fn("billing", { action: "checkout", plan, period, teams, back: back() });
  if (!r?.url) throw new Error(r?.error || "Couldn't open checkout.");
  location.assign(r.url);
}
/** Stripe's own page to change the card, switch monthly and yearly, see receipts or cancel. */
export async function manageBilling(): Promise<void> {
  const r = await fn("billing", { action: "portal", back: back() });
  if (!r?.url) throw new Error(r?.error || "Couldn't open billing.");
  location.assign(r.url);
}
/** Coming back from Stripe: "done" or "cancel", once (the note is taken off the address). */
export function billingReturn(): "done" | "cancel" | null {
  const q = new URLSearchParams(location.search), v = q.get("billing");
  if (v !== "done" && v !== "cancel") return null;
  q.delete("billing");
  const s = q.toString();
  history.replaceState(null, "", location.pathname + (s ? "?" + s : "") + location.hash);
  return v;
}
/** After paying, Stripe tells the server a moment later: look a few times until the plan shows up. */
export async function waitForPlan(has: (b: Billing) => boolean, tries = 6): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const b = await refreshBilling().catch(() => null);
    if (b && has(b)) return true;
    await new Promise((r) => setTimeout(r, 2000 + i * 1000));
  }
  return false;
}
