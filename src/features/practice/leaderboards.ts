/** Practice challenges and leaderboards. Pure: unit tested. */
import type { Challenge } from "../../data/model";
import { aggregate, SetState } from "../../sports/volleyball/engine";
import { hitting, passAvg, serveErrors } from "../../sports/volleyball/metrics";

export interface Row { p: string; best: number; last: number; lastDay: string; tries: number; pb: boolean }
/** Each player's best (and whether their latest is a new personal best), ranked. */
export function leaderboard(c: Challenge): Row[] {
  const by = new Map<string, { p: string; v: number; d: string }[]>();
  for (const e of c.entries) (by.get(e.p) || by.set(e.p, []).get(e.p)!).push(e);
  const better = (a: number, b: number) => (c.better === "low" ? a < b : a > b);
  const rows: Row[] = [];
  for (const [p, es] of by) {
    const sorted = es.slice().sort((a, b) => a.d.localeCompare(b.d));
    const last = sorted[sorted.length - 1], before = sorted.slice(0, -1);
    const best = sorted.reduce((m, e) => (better(e.v, m) ? e.v : m), sorted[0].v);
    rows.push({ p, best, last: last.v, lastDay: last.d, tries: es.length, pb: before.length > 0 && before.every((e) => better(last.v, e.v)) });
  }
  return rows.sort((a, b) => (c.better === "low" ? a.best - b.best : b.best - a.best) || b.tries - a.tries);
}

/** Leaders from tracked practice sessions (drills and scrimmages): passing, serving, hitting. Minimums keep one lucky rep off the top. */
export function practiceLeaders(sets: SetState[]): { title: string; rows: { p: string; v: string; n: number }[] }[] {
  const A = aggregate(sets), out: { title: string; rows: { p: string; v: string; n: number }[] }[] = [];
  const ids = Object.keys(A.ps);
  const pass = ids.map((p) => ({ p, s: A.ps[p] })).filter((x) => x.s.R >= 10).map((x) => ({ p: x.p, val: passAvg(x.s) || 0, n: x.s.R })).sort((a, b) => b.val - a.val);
  if (pass.length) out.push({ title: "Passing", rows: pass.slice(0, 5).map((x) => ({ p: x.p, v: x.val.toFixed(2), n: x.n })) });
  const serve = ids.map((p) => { const s = A.ps[p], n = s.SA + s.SI + serveErrors(s); return { p, n, val: n ? (n - serveErrors(s)) / n : 0 }; }).filter((x) => x.n >= 10).sort((a, b) => b.val - a.val);
  if (serve.length) out.push({ title: "Serves in", rows: serve.slice(0, 5).map((x) => ({ p: x.p, v: Math.round(100 * x.val) + "%", n: x.n })) });
  const hit = ids.map((p) => ({ p, s: A.ps[p] })).filter((x) => x.s.TA >= 10).map((x) => ({ p: x.p, val: hitting(x.s) || 0, n: x.s.TA })).sort((a, b) => b.val - a.val);
  if (hit.length) out.push({ title: "Hitting", rows: hit.slice(0, 5).map((x) => ({ p: x.p, v: (x.val >= 0 ? "." : "-.") + String(Math.round(Math.abs(x.val) * 1000)).padStart(3, "0"), n: x.n })) });
  return out;
}
