/** What the bench should look at right now: short alerts from the live match, for the Bench screen (coaches' iPads
 *  following one stat keeper). Each alert names the player or rotation and the numbers behind it; coaches decide.
 *  Pure: takes the aggregate of the sets in view and, for timeouts, the replay. */
import type { Agg, Replay } from "./engine";
import { hitting, passAvg, serveErrors } from "./metrics";
import { timeoutCall } from "./timeoutCall";

export type Tone = "warn" | "good" | "info";
export interface Alert { key: string; tone: Tone; text: string; urgent?: boolean }

const hit = (v: number) => (v < 0 ? "−" : "") + Math.abs(v).toFixed(3).replace(/^0/, "");

export function benchAlerts(A: Agg, name: (id: string) => string, opt: { R?: Replay | null; them?: string; setOnly?: boolean } = {}): Alert[] {
  const out: Alert[] = [];
  const tc = opt.R ? timeoutCall(opt.R, { them: opt.them }) : null;
  if (tc) out.push({ key: "to:" + tc.key, tone: "warn", text: "Timeout? " + tc.text, urgent: tc.urgent });
  // passers
  for (const [id, s] of Object.entries(A.ps)) {
    const avg = passAvg(s);
    if (avg != null && s.R >= 4 && avg < 1.5) out.push({ key: "rcv:" + id, tone: "warn", text: `${name(id)} is passing ${avg.toFixed(1)} on ${s.R} serves (${s.P0} aced).` });
  }
  // hitters
  for (const [id, s] of Object.entries(A.ps)) {
    const h = hitting(s); if (h == null || s.TA < 5) continue;
    if (h >= 0.35) out.push({ key: "hot:" + id, tone: "good", text: `${name(id)} is hot: ${hit(h)} (${s.K} kills on ${s.TA} swings).` });
    else if (h < 0.05) out.push({ key: "cold:" + id, tone: "warn", text: `${name(id)} is hitting ${hit(h)} (${s.K} kills, ${s.AE} errors on ${s.TA}).` });
  }
  // rotations that can't side out
  for (let r = 1; r <= 6; r++) {
    const R = A.rot[r]; if (!R || R.rn < 4) continue;
    const so = R.rw / R.rn;
    if (so < 0.4) out.push({ key: "rot:" + r, tone: "warn", text: `Rotation ${r} is siding out ${R.rw} of ${R.rn} (${Math.round(so * 100)}%).` });
  }
  // serving
  const se = serveErrors(A.T);
  if (se >= (opt.setOnly ? 3 : 6)) out.push({ key: "se", tone: "warn", text: `${se} missed serves${opt.setOnly ? " this set" : ""}. That's ${se} free points.` });
  // getting stuffed: only once covers are being tracked (CV seen this match), so a team that doesn't track them isn't nagged
  const cv = A.T.CV || 0;
  if (cv && A.T.AB >= 3 && A.T.AB > cv) out.push({ key: "cov", tone: "warn", text: `Blocked ${A.T.AB} times${opt.setOnly ? " this set" : ""}, covered ${cv}. Get low around the hitter.` });
  // their hitters
  const opp = Object.entries(A.opp).filter(([, o]) => o.K >= 3).sort((a, b) => b[1].K - a[1].K).slice(0, 2);
  for (const [o, line] of opp) {
    const z = Object.entries(line.z).sort((a, b) => b[1] - a[1])[0];
    out.push({ key: "opp:" + o, tone: "info", text: `${/^\d+$/.test(o) ? "Their #" + o : o}: ${line.K} kills${z && z[1] >= 2 ? `, mostly to zone ${z[0]} (${z[1]})` : ""}.` });
  }
  const order: Record<Tone, number> = { warn: 0, info: 1, good: 2 };
  return out.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || order[a.tone] - order[b.tone]);
}

/** The last time we played this opponent: the result, their top hitters and where they hit, and our weakest rotation.
 *  `past`: earlier finished matches against them, newest first: sets won each way and the aggregate of their sets. */
export interface LastTime { date: string; us: number; them: number; hitters: { who: string; K: number; zone?: string }[]; weakRot?: { r: number; rw: number; rn: number }; meetings: number }
export function lastTime(past: { date: string; us: number; them: number; A: Agg }[]): LastTime | null {
  const p = past[0]; if (!p) return null;
  const A = p.A;
  const hitters = Object.entries(A.opp).filter(([, o]) => o.K > 0).sort((a, b) => b[1].K - a[1].K).slice(0, 3)
    .map(([o, x]) => { const z = Object.entries(x.z).sort((a, b) => b[1] - a[1])[0]; return { who: /^\d+$/.test(o) ? "#" + o : o, K: x.K, zone: z && z[1] >= 2 ? z[0] : undefined }; });
  let weakRot: LastTime["weakRot"];
  for (let r = 1; r <= 6; r++) { const x = A.rot[r]; if (x && x.rn >= 4 && (!weakRot || x.rw / x.rn < weakRot.rw / weakRot.rn)) weakRot = { r, rw: x.rw, rn: x.rn }; }
  return { date: p.date, us: p.us, them: p.them, hitters, weakRot, meetings: past.length };
}

export const BENCH_CARDS: [string, string][] = [
  ["alerts", "Needs attention"], ["history", "Last time vs them"], ["hitting", "Hitting"], ["passing", "Serve receive"], ["serving", "Serving"],
  ["rotations", "Rotations"], ["them", "Their hitters"], ["plays", "Last plays"],
];
export const BENCH_DEFAULT = ["alerts", "history", "hitting", "passing", "rotations"];
