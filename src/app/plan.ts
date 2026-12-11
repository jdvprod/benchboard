/** What the current team may use: everything while billing is off (until 2027), in the trial and on a plan; afterwards the free tier. */
import { access, billingOn, Feature, featureOk } from "./flags";
import { matchesOf, team } from "../data/store";
import { refreshIfOld, teamPlan } from "./billing";

export function can(f: Feature): boolean {
  if (!billingOn()) return true;
  const t = team(); if (!t || t.sample) return true;
  if ((globalThis as any).__FC_TEST_BILLING === "free") return featureOk(f, { ok: false, why: "trial over" }); // tests: a team past its trial
  refreshIfOld();
  // the plan comes from the server (what Stripe said), never from the team record, which any of its coaches can edit
  const p = teamPlan(t.id);
  return featureOk(f, access({ createdAt: t.createdAt, plan: p?.plan, paidUntil: p?.until }, matchesOf().filter((m) => m.status === "done" && m.kind === "match").length));
}
