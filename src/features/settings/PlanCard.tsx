/** Settings → Plan: what this team and this account have, and (once billing is on) buying or managing a plan through
 * Stripe. While billing is off it just says everything is free, and until when. */
import { useEffect, useState } from "react";
import { all, matchesOf, team, toast } from "../../data/store";
import { access, billingOn, CLUB_MIN, FREE_LIST, Plan, PRICES } from "../../app/flags";
import { billingReturn, checkout, manageBilling, refreshBilling, teamPlan, useBilling, waitForPlan, type Period } from "../../app/billing";
import { isViewer } from "../../app/viewAs";
import { isFamily } from "../team/FamilyHub";
import { cloudAvailable, currentUser } from "../../cloud/client";
import { isLinked } from "../../cloud/sync";
import { placeUrl } from "../../cloud/links";
import { Card, Seg, SetRow } from "../../ui/kit";
import { FREE_UNTIL } from "../../app/freeUntil";

const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? d + "T12:00:00" : d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) : "");
const money = (n: number) => "$" + (Number.isInteger(n) ? n : n.toFixed(2));
const NAMES: Record<Plan, string> = { team: "Team", club: "Club", player: "Player", trainer: "Trainer" };
const pricing = () => placeUrl("home").replace(/[^/]*$/, "") + "pricing.html";

export function PlanCard() {
  const t = team(), b = useBilling(), user = currentUser();
  const [period, setPeriod] = useState<Period>("year"), [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState(""), [club, setClub] = useState<string[] | null>(null);
  useEffect(() => {
    if (!user || !cloudAvailable()) return;
    const back = billingReturn();
    if (back === "cancel") toast("Checkout canceled. Nothing was charged.");
    if (back === "done") {
      toast("Thanks! Turning your plan on…");
      waitForPlan((x) => x.teams.length + x.me.length > 0).then((ok) => toast(ok ? "Your plan is on." : "Payment received. Your plan shows up here in a minute or two."));
    } else refreshBilling().catch(() => {});
  }, [user?.id]);
  if (!t) return null;
  const family = isFamily() || isViewer(t.id), on = billingOn();
  const tp = teamPlan(t.id), mine = b?.me || [];
  const go = async (key: string, f: () => Promise<void>) => { setBusy(key); setErr(""); try { await f(); } catch (e: any) { setErr(e?.message || "That didn't work. Try again."); setBusy(null); } };

  // ----- billing off: everything's free, and until when -----
  if (!on) return <Card title="Plan">
    <p className="small" style={{ margin: 0 }}>Every feature is free for every team through {day(new Date(new Date(FREE_UNTIL + "T12:00:00").getTime() - 86400e3).toISOString().slice(0, 10))}. Paid plans start in 2027, and we'll email you at least 30 days before anything changes. Nothing is ever charged unless you choose a plan, and FloorCall Live stays free for families.</p>
    <p className="small" style={{ margin: "6px 0 0" }}><a href={pricing()} target="_blank" rel="noopener">See the plans</a></p>
    {(tp || mine.length > 0) && <p className="small muted" style={{ margin: "6px 0 0" }}>{tp ? `${t.name}: ${NAMES[tp.plan]} plan through ${day(tp.until)}. ` : ""}{mine.map((m) => `Your ${NAMES[m.plan]} plan: through ${day(m.until)}.`).join(" ")}</p>}
  </Card>;

  // ----- billing on -----
  const done = matchesOf().filter((m) => m.status === "done" && m.kind === "match").length;
  const a = access({ createdAt: t.createdAt, plan: tp?.plan, paidUntil: tp?.until }, done);
  const status = tp ? `${NAMES[tp.plan]} plan, paid through ${day(tp.until)}.`
    : a.ok && a.why === "trial" ? `Free trial${a.endsAt ? ` until ${new Date(a.endsAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""} (${a.note}).`
    : "Free plan: " + FREE_LIST.join(", ").toLowerCase() + ".";
  const mineTeams = all("teams").filter((x) => !x.sample && isLinked(x.id) && !isViewer(x.id));
  const clubTeams = club ?? mineTeams.filter((x) => !teamPlan(x.id)).map((x) => x.id);
  const signin = !user ? "Sign in to choose a plan." : !cloudAvailable() ? "Plans need the cloud." : "";
  const buy = (plan: Plan, teams: string[], label: string) => {
    const per = PRICES[plan][period] != null ? period : (Object.keys(PRICES[plan])[0] as Period);
    const n = PRICES[plan][per]!, total = plan === "club" ? n * teams.length : n;
    return <button className="btn primary" disabled={!!busy || !!signin} onClick={() => go(plan, () => checkout(plan, per, teams))}>{busy === plan ? "Opening checkout…" : `${label}: ${money(total)} a ${per}`}</button>;
  };
  const subs = (b?.subs || []).filter((s) => s.status !== "canceled" && s.status !== "incomplete_expired");

  return <Card title="Plan">
    {!family && <SetRow title={t.name} sub={status}>{tp ? null : <Seg value={period} onChange={setPeriod} options={[["year", "Yearly"], ["month", "Monthly"]]} label="Billing period" />}</SetRow>}
    {!family && !tp && (isLinked(t.id) ? <div className="row">{buy("team", [t.id], "Team plan")}<span className="small muted">Covers {t.name}'s coaches, players and families.</span></div>
      : <p className="small muted">Sync {t.name} first (Team tab), so its plan follows it to every coach and family.</p>)}
    {!family && mineTeams.length >= CLUB_MIN && <div className="setgroup">
      <div className="setgroup-hd"><b>Club plan</b><span>{money(PRICES.club.year!)} per team per year, for {CLUB_MIN} teams or more.</span></div>
      <div className="row" style={{ flexWrap: "wrap" }}>{mineTeams.map((x) => <label key={x.id} className="row small" style={{ gap: 4 }}><input type="checkbox" disabled={!!teamPlan(x.id)} checked={clubTeams.includes(x.id)} onChange={(e) => setClub(e.target.checked ? [...clubTeams, x.id] : clubTeams.filter((y) => y !== x.id))} /> {x.name}{teamPlan(x.id) ? " (paid)" : ""}</label>)}</div>
      {clubTeams.length >= CLUB_MIN ? <div className="row">{buy("club", clubTeams, `Club plan for ${clubTeams.length} teams`)}</div> : <span className="small muted">Pick at least {CLUB_MIN} teams.</span>}
    </div>}
    {family && <SetRow title="Your FloorCall" sub={tp ? `${t.name}'s ${NAMES[tp.plan]} plan covers you through ${day(tp.until)}.` : "FloorCall Live is free. The Player plan adds Beach and the recruiting tools."}>
      {!mine.some((m) => m.plan === "player") && <Seg value={period} onChange={setPeriod} options={[["year", "Yearly"], ["month", "Monthly"]]} label="Billing period" />}
    </SetRow>}
    {family && !mine.some((m) => m.plan === "player") && <div className="row">{buy("player", [], "Player plan")}</div>}
    {!family && !tp && !mine.some((m) => m.plan === "trainer") && <p className="small muted" style={{ margin: 0 }}>Private lessons only? The Trainer plan ({money(PRICES.trainer.month!)} a month or {money(PRICES.trainer.year!)} a year) covers FloorCall Lessons. <button className="linkish" disabled={!!busy || !!signin} onClick={() => go("trainer", () => checkout("trainer", period, []))}>Get the Trainer plan</button></p>}
    {mine.map((m) => <p key={m.plan} className="small" style={{ margin: 0 }}>Your {NAMES[m.plan]} plan: through {day(m.until)}.</p>)}
    {subs.length > 0 && <ul className="small plan-subs">{subs.map((s, i) => <li key={i}>{NAMES[s.plan]}{s.plan === "club" ? ` (${s.quantity} teams)` : ""}, {s.period === "month" ? "monthly" : "yearly"}: {s.status === "past_due" ? "the last payment didn't go through; Stripe will try again" : s.cancel ? `ends ${day(s.until)}` : `renews ${day(s.until)}`}</li>)}</ul>}
    <div className="row">
      {b?.customer && <button className="btn" disabled={!!busy} onClick={() => go("portal", manageBilling)}>{busy === "portal" ? "Opening…" : "Manage billing"}</button>}
      <a className="small" href={pricing()} target="_blank" rel="noopener">Compare plans</a>
    </div>
    {signin && <p className="small muted" style={{ margin: 0 }}>{signin}</p>}
    {err && <p className="small" role="alert" style={{ margin: 0 }}>{err}</p>}
    <p className="small muted" style={{ margin: 0 }}>Payments are handled by Stripe; FloorCall never sees your card. Cancel any time from Manage billing: the plan runs to the end of what you paid for.</p>
  </Card>;
}
