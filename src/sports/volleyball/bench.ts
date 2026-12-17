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
  // their hitters
  const opp = Object.entries(A.opp).filter(([, o]) => o.K >= 3).sort((a, b) => b[1].K - a[1].K).slice(0, 2);
  for (const [o, line] of opp) {
    const z = Object.entries(line.z).sort((a, b) => b[1] - a[1])[0];
    out.push({ key: "opp:" + o, tone: "info", text: `${/^\d+$/.test(o) ? "Their #" + o : o}: ${line.K} kills${z && z[1] >= 2 ? `, mostly to zone ${z[0]} (${z[1]})` : ""}.` });
  }
  const order: Record<Tone, number> = { warn: 0, info: 1, good: 2 };
  return out.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || order[a.tone] - order[b.tone]);
}

export const BENCH_CARDS: [string, string][] = [
  ["alerts", "Needs attention"], ["hitting", "Hitting"], ["passing", "Serve receive"], ["serving", "Serving"],
  ["rotations", "Rotations"], ["them", "Their hitters"], ["plays", "Last plays"],
];
export const BENCH_DEFAULT = ["alerts", "hitting", "passing", "rotations"];
