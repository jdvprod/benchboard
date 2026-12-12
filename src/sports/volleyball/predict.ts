/** Match prediction: how a match against an opponent should go, rotation by rotation, and which rotation to start in.
 *
 * Volleyball's rally scoring makes this exactly computable, so instead of simulating thousands of matches at random
 * (a Monte Carlo estimate, which wobbles from run to run) this works the chance out exactly: every score, who's
 * serving and which rotation we're in, with our rotation turning each time we side out. Same answer a simulation
 * gets with infinitely many runs. A seeded simulation is here too, for the score spread (how close sets tend to be).
 *
 * The rates come from our season, rotation by rotation, pulled toward our overall rates where a rotation has few
 * rallies, and shifted by how we've done against this opponent (pulled toward our season where we've played them
 * little). Pure and unit tested. */
import type { Agg } from "./engine";

export interface RotRates { /** chance we win a rally on our serve, in rotations 1–6 (index 0–5) */ serve: number[]; /** chance we side out on their serve */ recv: number[]; /** rallies behind the numbers */ n: number; vsN: number }

const logit = (p: number) => Math.log(p / (1 - p)), inv = (x: number) => 1 / (1 + Math.exp(-x));
const clamp = (p: number) => Math.min(0.95, Math.max(0.05, p));
/** Typical rates when there's nothing yet: receiving teams side out about 58% of the time. */
const PRIOR = { serve: 0.42, recv: 0.58 }, K_ROT = 20, K_ALL = 30, K_VS = 40;

export function ratesFor(season: Agg, vs?: Agg | null): RotRates {
  let sw = 0, sn = 0, rw = 0, rn = 0;
  for (let r = 1; r <= 6; r++) { const x = season.rot[r]; if (!x) continue; sw += x.sw; sn += x.sn; rw += x.rw; rn += x.rn; }
  const allS = (sw + PRIOR.serve * K_ALL) / (sn + K_ALL), allR = (rw + PRIOR.recv * K_ALL) / (rn + K_ALL);
  // against them: how far from our usual we've been, in log-odds, shrunk by how much we've seen of them
  let dS = 0, dR = 0, vsN = 0;
  if (vs) {
    let vsw = 0, vsn = 0, vrw = 0, vrn = 0;
    for (let r = 1; r <= 6; r++) { const x = vs.rot[r]; if (!x) continue; vsw += x.sw; vsn += x.sn; vrw += x.rw; vrn += x.rn; }
    vsN = vsn + vrn;
    dS = logit(clamp((vsw + allS * K_VS) / (vsn + K_VS))) - logit(clamp(allS));
    dR = logit(clamp((vrw + allR * K_VS) / (vrn + K_VS))) - logit(clamp(allR));
  }
  const serve: number[] = [], recv: number[] = [];
  for (let r = 1; r <= 6; r++) {
    const x = season.rot[r] || { sw: 0, sn: 0, rw: 0, rn: 0 };
    serve.push(clamp(inv(logit(clamp((x.sw + allS * K_ROT) / (x.sn + K_ROT))) + dS)));
    recv.push(clamp(inv(logit(clamp((x.rw + allR * K_ROT) / (x.rn + K_ROT))) + dR)));
  }
  return { serve, recv, n: sn + rn, vsN };
}

type Side = "us" | "them";
/** The chance we win a set from 0–0, starting in rotation `start` (1–6), with `first` serving. To `to`, win by two.
 * Long deuce runs are cut at 12 points past `to` (each extra point there changes the answer by well under 0.1%). */
export function setChance(R: RotRates, start: number, first: Side, to = 25): number {
  const top = to + 12, memo = new Map<number, number>();
  const f = (a: number, b: number, srv: Side, rot: number): number => {
    if (a >= to && a - b >= 2) return 1; if (b >= to && b - a >= 2) return 0;
    if (a >= top || b >= top) return 0.5;
    const k = ((a * 64 + b) * 2 + (srv === "us" ? 0 : 1)) * 8 + rot; const hit = memo.get(k); if (hit !== undefined) return hit;
    let v: number;
    if (srv === "us") { const p = R.serve[rot - 1]; v = p * f(a + 1, b, "us", rot) + (1 - p) * f(a, b + 1, "them", rot); }
    else { const p = R.recv[rot - 1], next = (rot % 6) + 1; v = p * f(a + 1, b, "us", next) + (1 - p) * f(a, b + 1, "them", rot); } // a side-out turns our rotation
    memo.set(k, v); return v;
  };
  return f(0, 0, first, start);
}

/** The chance we win the match: best of `bestOf` sets (the last to `decider`), with who serves first in each set
 * alternating and not known in advance (an even chance), and our starting rotation in every set. */
export function matchChance(R: RotRates, start: number, bestOf = 3, to = 25, decider = 15): number {
  const need = Math.ceil(bestOf / 2), last = bestOf;
  const set = (n: number) => { const t = n === last ? decider : to; return (setChance(R, start, "us", t) + setChance(R, start, "them", t)) / 2; };
  const memo = new Map<string, number>();
  const g = (a: number, b: number): number => {
    if (a >= need) return 1; if (b >= need) return 0;
    const k = a + ":" + b, hit = memo.get(k); if (hit !== undefined) return hit;
    const p = set(a + b + 1), v = p * g(a + 1, b) + (1 - p) * g(a, b + 1); memo.set(k, v); return v;
  };
  return g(0, 0);
}

export interface Prediction {
  rates: RotRates;
  /** by starting rotation 1–6: our chance in a set (either side serving first) and the match */
  byStart: { rot: number; set: number; serveFirst: number; recvFirst: number; match: number }[];
  best: number; worst: number;
  /** typical set scores from a seeded simulation, starting in the best rotation */
  spread: { win: number; closeShare: number; avgMargin: number; runs: number };
}

/** Everything for the matchup page. */
export function predict(season: Agg, vs: Agg | null, o: { bestOf?: number; to?: number; decider?: number; runs?: number; seed?: number } = {}): Prediction {
  const R = ratesFor(season, vs), bestOf = o.bestOf || 3, to = o.to || 25, decider = o.decider || 15;
  const byStart = [1, 2, 3, 4, 5, 6].map((rot) => {
    const sf = setChance(R, rot, "us", to), rf = setChance(R, rot, "them", to);
    return { rot, set: (sf + rf) / 2, serveFirst: sf, recvFirst: rf, match: matchChance(R, rot, bestOf, to, decider) };
  });
  const sorted = byStart.slice().sort((a, b) => b.set - a.set);
  return { rates: R, byStart, best: sorted[0].rot, worst: sorted[sorted.length - 1].rot, spread: simulateSets(R, sorted[0].rot, o.runs || 4000, to, o.seed ?? 7) };
}

/** A seeded simulation of `runs` sets: how often we win, how many are decided by 2–3 points, and the average margin. */
export function simulateSets(R: RotRates, start: number, runs = 4000, to = 25, seed = 7): Prediction["spread"] {
  let s = seed >>> 0 || 1; const rnd = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  let wins = 0, close = 0, margin = 0;
  for (let i = 0; i < runs; i++) {
    let a = 0, b = 0, rot = start, srv: Side = i % 2 ? "us" : "them";
    while (!((a >= to || b >= to) && Math.abs(a - b) >= 2)) {
      if (srv === "us") { if (rnd() < R.serve[rot - 1]) a++; else { b++; srv = "them"; } }
      else if (rnd() < R.recv[rot - 1]) { a++; srv = "us"; rot = (rot % 6) + 1; } else b++;
    }
    if (a > b) wins++; if (Math.abs(a - b) <= 3) close++; margin += a - b;
  }
  return { win: wins / runs, closeShare: close / runs, avgMargin: margin / runs, runs };
}
