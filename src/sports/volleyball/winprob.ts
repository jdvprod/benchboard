/** Win probability, rally by rally. Rally scoring makes it exact once two numbers are known: how often each team
 * wins a rally on its own serve (the other side's side-out rate is the rest). Those come from the match so far,
 * pulled toward a typical side-out rate until enough rallies are in, so the first few points don't swing it wildly.
 * Pure and unit tested. */
import type { Replay, SetState } from "./engine";

type Side = "us" | "them";
/** A typical side-out rate (the receiving team wins about 58% of rallies in high school and club play), and how many
 * rallies of evidence that prior is worth (about a set and a half). */
export const PRIOR_SO = 0.58, PRIOR_N = 40;

export interface Rates { /** we win a rally we serve */ usServe: number; /** we win a rally they serve (our side-out) */ usRecv: number }

/** The chance we win the set from a score, with `serve` serving next. `to` points, win by two, optional cap. */
export function setWin(us: number, them: number, serve: Side, r: Rates, to = 25, cap: number | null = null): number {
  const A = clamp(r.usServe), B = clamp(r.usRecv);
  // from a tie at deuce, with us or them serving: a two-state system, solved exactly
  // Tu = A(A + (1-A)Tt) + (1-A)B·Tu ;  Tt = B(A + (1-A)Tt) + (1-B)B·Tu
  const a11 = 1 - (1 - A) * B, a12 = -A * (1 - A), b1 = A * A, a21 = -(1 - B) * B, a22 = 1 - B * (1 - A), b2 = B * A;
  const det = a11 * a22 - a12 * a21, Tu = (b1 * a22 - a12 * b2) / det, Tt = (a11 * b2 - a21 * b1) / det;
  // scores past a tie at deuce are the tie again (or an advantage), so the table never needs to go past to + 1, or the cap
  const top = (cap || to) + 2, memo = new Float64Array(top * top * 2).fill(-1);
  const f = (a: number, b: number, s: Side): number => {
    if (cap && a >= cap) return 1; if (cap && b >= cap) return 0;
    if (a >= to && a - b >= 2) return 1; if (b >= to && b - a >= 2) return 0;
    if (!cap && a === b && a >= to - 1) return s === "us" ? Tu : Tt;
    const key = a < top && b < top ? (a * top + b) * 2 + (s === "us" ? 0 : 1) : -1; if (key >= 0 && memo[key] >= 0) return memo[key];
    const p = s === "us" ? A : B, v = p * f(a + 1, b, "us") + (1 - p) * f(a, b + 1, "them");
    if (key >= 0) memo[key] = v; return v;
  };
  return f(us, them, serve);
}
/** A fresh set's chance from 0-0 (who serves first not known: the average of both), cached: it's asked for on every
 * rally of every match, and the rates barely move from one rally to the next. */
const freshCache = new Map<string, number>();
function freshSet(r: Rates, to: number, cap: number | null): number {
  const k = `${r.usServe.toFixed(4)}|${r.usRecv.toFixed(4)}|${to}|${cap ?? ""}`; const hit = freshCache.get(k); if (hit != null) return hit;
  const v = (setWin(0, 0, "us", r, to, cap) + setWin(0, 0, "them", r, to, cap)) / 2;
  if (freshCache.size > 20000) freshCache.clear(); freshCache.set(k, v); return v;
}
const clamp = (p: number) => Math.min(0.97, Math.max(0.03, p));

/** The chance we win the match: sets won so far, the set being played (its own chance), and fresh sets after it
 * (who serves first in those isn't known yet, so the average of both). Best of 3 or 5; the last set to `decider`. */
export function matchWin(wonUs: number, wonThem: number, curSet: number | null, need: number, r: Rates, to = 25, decider = 15, cap: number | null = null): number {
  const total = need * 2 - 1;
  const fresh = (n: number) => { const last = n === total; return freshSet(r, last ? decider : to, last ? null : cap); };
  const memo = new Map<string, number>();
  const g = (a: number, b: number): number => {
    if (a >= need) return 1; if (b >= need) return 0;
    const k = a + ":" + b; const hit = memo.get(k); if (hit != null) return hit;
    const p = fresh(a + b + 1), v = p * g(a + 1, b) + (1 - p) * g(a, b + 1); memo.set(k, v); return v;
  };
  if (curSet == null) return g(wonUs, wonThem);
  return curSet * g(wonUs + 1, wonThem) + (1 - curSet) * g(wonUs, wonThem + 1);
}

/** Side-out rates from rallies so far, pulled toward the prior. */
export function ratesFrom(counts: { usSrvN: number; usSrvW: number; themSrvN: number; themSrvW: number }): Rates {
  return {
    usServe: (counts.usSrvW + (1 - PRIOR_SO) * PRIOR_N) / (counts.usSrvN + PRIOR_N),
    usRecv: (counts.themSrvW + PRIOR_SO * PRIOR_N) / (counts.themSrvN + PRIOR_N),
  };
}

export interface WinPoint { set: number; i: number; us: number; them: number; w: Side; /** after this rally */ pSet: number; pMatch: number | null; /** change in the match (or set) chance */ swing: number }

/** Rally by rally across the match: the chance we win the set and the match after each rally, with what each rally
 * was worth. Each point uses only the rallies before it, the way it looked live. Pool play (two sets, both played)
 * has no match chance. */
export function winSeries(R: Replay, opt: { bestOf?: number; setTo?: number; decider?: number; cap?: number | null } = {}): { pts: WinPoint[]; start: number | null; now: { pSet: number | null; pMatch: number | null } } {
  const need = R.need || Math.ceil((opt.bestOf || 5) / 2), pool = (opt.bestOf || 5) % 2 === 0;
  const to = opt.setTo || 25, decider = opt.decider || 15, cap = opt.cap ?? null, total = need * 2 - 1;
  const c = { usSrvN: 0, usSrvW: 0, themSrvN: 0, themSrvW: 0 }, pts: WinPoint[] = [];
  let wonUs = 0, wonThem = 0, before = pool ? null : matchWin(0, 0, null, need, ratesFrom(c), to, decider, cap);
  const start = before;
  const sets = R.sets.filter((s) => s.rallies.length);
  for (const s of sets) {
    const target = s.target || (s.n === total && !pool ? decider : to);
    let us = 0, them = 0;
    // the chance from a score with given rates: the set, and the match around it
    const chance = (a: number, b: number, next: Side, rt: Rates) => {
      const done = ((a >= target || b >= target) && Math.abs(a - b) >= 2) || (cap != null && s.n !== total && (a >= cap || b >= cap));
      const pSet = done ? (a > b ? 1 : 0) : setWin(a, b, next, rt, target, s.n === total ? null : cap);
      const pMatch = pool ? null : done ? matchWin(wonUs + (a > b ? 1 : 0), wonThem + (a > b ? 0 : 1), null, need, rt, to, decider, cap) : matchWin(wonUs, wonThem, pSet, need, rt, to, decider, cap);
      return { pSet, pMatch };
    };
    s.rallies.forEach((r, i) => {
      if (r.us != null && r.them != null) { us = r.us; them = r.them; }
      // what the rally was worth: before and after it, judged with what was known before it (the estimate of each
      // side's side-out rate moving is not a swing)
      const rt0 = ratesFrom(c), b0 = chance(us, them, r.server, rt0);
      if (r.server === "us") { c.usSrvN++; if (r.w === "us") c.usSrvW++; } else { c.themSrvN++; if (r.w === "us") c.themSrvW++; }
      if (r.w === "us") us++; else them++;
      const a0 = chance(us, them, r.w, rt0), now = chance(us, them, r.w, ratesFrom(c));
      pts.push({ set: s.n, i, us, them, w: r.w, pSet: now.pSet, pMatch: now.pMatch, swing: pool ? a0.pSet - b0.pSet : a0.pMatch! - b0.pMatch! });
    });
    if (s.over || s.winner) { if ((s.winner ?? (us > them ? "us" : "them")) === "us") wonUs++; else wonThem++; }
  }
  const cur = R.cur && !R.matchOver ? R.cur : null, rt = ratesFrom(c);
  const pSetNow = cur && !cur.over ? setWin(cur.us, cur.them, cur.serve, rt, cur.target || to, cap) : null;
  const pMatchNow = pool ? null : R.matchOver ? (R.wonUs > R.wonThem ? 1 : 0) : matchWin(R.wonUs, R.wonThem, pSetNow, need, rt, to, decider, cap);
  return { pts, start, now: { pSet: pSetNow, pMatch: pMatchNow } };
}

/** The rallies that moved the match most: the biggest swings, largest first. */
export function biggestSwings(pts: WinPoint[], n = 3): WinPoint[] {
  return [...pts].sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing)).slice(0, n);
}

export type { SetState };

/** One play that moved the win chance, for the clutch list. */
export interface BigPlay { p: string; swing: number; set: number; us: number; them: number; end: string; w: Side; match: number }
export interface WinAdded {
  /** the player's own plays: kills, aces and blocks add the swing they won, her errors the swing they lost */
  plays: number; nPlays: number; big: number; bigWon: number;
  /** the team's swing on every rally she was on the court for (a +/- weighted by how much each point mattered) */
  court: number; nCourt: number; best: BigPlay | null;
}

/** Win chance added, player by player, over a set of matches: the swing of every rally a player ended goes to her
 * (an error counts against), and the swing of every rally she was on the court for goes to her court number. Pool
 * play counts the set chance. Swings are in win-chance points (0.1 = ten percent). */
export function winAdded(items: { R: Replay; bestOf?: number; setTo?: number; cap?: number | null }[], bigAt = 0.05): { by: Map<string, WinAdded>; plays: BigPlay[] } {
  const by = new Map<string, WinAdded>(), plays: BigPlay[] = [];
  const of = (id: string) => { let x = by.get(id); if (!x) by.set(id, (x = { plays: 0, nPlays: 0, big: 0, bigWon: 0, court: 0, nCourt: 0, best: null })); return x; };
  items.forEach((it, mi) => {
    const W = winSeries(it.R, it), sets = it.R.sets.filter((s) => s.rallies.length); let k = 0;
    for (const s of sets) for (const r of s.rallies) {
      const pt = W.pts[k++]; if (!pt) continue;
      for (const id of r.onCourt || []) { const x = of(id); x.court += pt.swing; x.nCourt++; }
      if (!r.p) continue;
      const x = of(r.p), sw = pt.swing; x.plays += sw; x.nPlays++;
      if (Math.abs(sw) >= bigAt) { x.big++; if (r.w === "us") x.bigWon++; }
      const bp: BigPlay = { p: r.p, swing: sw, set: s.n, us: pt.us, them: pt.them, end: r.end, w: r.w, match: mi };
      if (sw > 0 && (!x.best || sw > x.best.swing)) x.best = bp;
      plays.push(bp);
    }
  });
  plays.sort((a, b) => Math.abs(b.swing) - Math.abs(a.swing));
  return { by, plays };
}
