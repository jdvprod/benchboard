/** Lining up a match tracked live with its film, from the referee's whistle.
 *
 * A live-tracked play only knows when it was tapped, a few seconds after the ball dropped, and the video's start is a
 * guess ("First serve at"). The whistle finds every rally in the film (rallies.ts). This file pairs each point that was
 * tracked with the rally it happened in, so every play's clip is its whole rally, from serve whistle to end whistle,
 * and needs no lining up by hand.
 *
 * The pairing doesn't trust any clock. It trusts rhythm: the time from one point to the next on the bench matches
 * the time from one rally's end to the next in the film, give or take how fast the stat keeper tapped. A missed
 * whistle, an extra one, a point nobody tracked or a break in the recording each cost a little, and the best pairing
 * for the whole match wins. Pure, so it's unit tested.
 *
 * Then the film reader's touches (src/film/auto) borrow names from the tapped plays in the same rally: Maya's dig,
 * tapped live, names the dig the film reader saw, so "Maya's digs" works on film with no names typed in. */
import type { LogEntry } from "../sports/volleyball/engine";
import type { Rally } from "./rallies";

export interface Point { ids: string[]; at: number } // the play ids of one point; at = seconds, when its last play was tapped

/** The points in a match log, each with the plays tapped during it. `ts` gives each play's tap time (ms). */
export function pointsOf(log: LogEntry[], ts: Map<string, number>): Point[] {
  const out: Point[] = []; let cur: string[] = [];
  for (const l of log) {
    if (l.kind === "set" || l.kind === "adj") { cur = []; continue; } // a new set or a score fix: nothing carries over
    if (l.kind !== "stat" && l.kind !== "tag") continue;
    cur.push(l.id);
    if (l.kind === "stat" && l.w) { const t = ts.get(l.id); if (typeof t === "number") out.push({ ids: cur, at: t / 1000 }); cur = []; }
  }
  return out;
}

/** For each point (time it was tapped, seconds), the index of its rally (by rally end), or -1. */
export function alignPoints(at: number[], ends: number[], o: { maxSkip?: number; guess?: number } = {}): number[] {
  const n = at.length, m = ends.length, K = o.maxSkip ?? 5;
  const out = new Array(n).fill(-1);
  if (!n || !m) return out;
  const REWARD = 10, SKIP_P = 3, SKIP_R = 2;
  // how well two gaps agree: a tap lands 1–10 s after the whistle, so ±4 s is normal; a recording break or a
  // long dispute shows as one big miss, which costs at most a little more than a skipped rally would
  const gapCost = (d: number) => Math.min(9, Math.max(0, Math.abs(d) - 3) * 0.8);
  // where the clock says it should be (the tap a few seconds after the whistle), as a gentle pull only
  const clock = (i: number, j: number) => (o.guess == null ? 0 : Math.min(4, Math.abs(at[i] - o.guess - 4 - ends[j]) / 15));
  const pass = (lag: (i: number, j: number) => number) => {
    const res = new Array(n).fill(-1);
    const f = Array.from({ length: n }, () => new Float64Array(m).fill(-Infinity));
    const from: Int32Array[] = Array.from({ length: n }, () => new Int32Array(m).fill(-1));
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const c = lag(i, j);
      // the first paired point: the points before it were not seen (rallies before it are warm-ups or not tracked: free)
      let best = REWARD - i * SKIP_P - c, arg = -1;
      for (let pi = Math.max(0, i - K); pi < i; pi++) for (let pj = Math.max(0, j - K); pj < j; pj++) {
        const prev = f[pi][pj]; if (prev === -Infinity) continue;
        const v = prev + REWARD - c - (i - pi - 1) * SKIP_P - (j - pj - 1) * SKIP_R - gapCost(at[i] - at[pi] - (ends[j] - ends[pj]));
        if (v > best) { best = v; arg = pi * m + pj; }
      }
      f[i][j] = best; from[i][j] = arg;
    }
    let bi = -1, bj = -1, bv = -Infinity;
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const v = f[i][j] - (n - 1 - i) * SKIP_P; if (v > bv) { bv = v; bi = i; bj = j; } }
    for (let i = bi, j = bj; i >= 0; ) { res[i] = j; const a = from[i][j]; if (a < 0) break; i = Math.floor(a / m); j = a % m; }
    return res;
  };
  const first = pass(clock);
  // second pass: how late the taps ran nearby (the median over the ten closest pairings) says where each point's
  // rally ended, which settles a stray whistle sitting a few seconds from a real one; a break in the recording
  // just moves the local median
  const lateAt = (i: number) => { const xs: number[] = []; for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 5); k++) if (first[k] >= 0) xs.push(at[k] - ends[first[k]]); xs.sort((a, b) => a - b); return xs.length >= 3 ? xs[xs.length >> 1] : null; };
  const late = at.map((_, i) => lateAt(i));
  out.splice(0, n, ...pass((i, j) => { const L = late[i]; return clock(i, j) + (L == null ? 0 : Math.min(4, Math.max(0, Math.abs(at[i] - ends[j] - L) - 3) * 0.7)); }));
  // with fewer than three points paired the rhythm proves nothing, unless the clock agrees too
  const paired = out.filter((j) => j >= 0).length;
  if (paired < 3 && o.guess == null) return out.fill(-1);
  return out;
}

/** Every play's rally, as [start, end] seconds of the video: plays statted on the film by their video time, plays
 * tracked live by pairing their points with the rallies. Empty when the film has no rallies found. */
export function rallyOfPlays(rallies: Rally[], log: LogEntry[], ts: Map<string, number>, vt?: Map<string, number>, guess?: number): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  if (!rallies.length) return out;
  const live = log.filter((l) => (l.kind === "stat" || l.kind === "tag") && !vt?.has(l.id));
  // plays carrying their video time: the rally they're in, or the one that just ended (taps come after the whistle)
  if (vt) for (const [id, t] of vt) {
    let k = -1; for (let i = 0; i < rallies.length; i++) { const r = rallies[i], next = rallies[i + 1]?.start ?? Infinity; if (t >= r.start - 0.5 && t <= Math.min(r.end + 8, next)) { k = i; break; } }
    if (k >= 0) out.set(id, [rallies[k].start, rallies[k].end]);
  }
  if (live.length) {
    const liveSet = new Set(live.map((l) => l.id));
    const pts = pointsOf(log, ts).map((p) => ({ ...p, ids: p.ids.filter((x) => liveSet.has(x)) })).filter((p) => p.ids.length);
    const pair = alignPoints(pts.map((p) => p.at), rallies.map((r) => r.end), { guess });
    pts.forEach((p, i) => { const j = pair[i]; if (j >= 0) for (const id of p.ids) out.set(id, [rallies[j].start, rallies[j].end]); });
  }
  return out;
}

/* ---------- names for the film reader's touches ---------- */
type Sk = "serve" | "receive" | "set" | "attack" | "block" | "dig" | "over";
export interface NamedTouch { t: number; s: Sk; h: "us" | "them" | null; r: number; p?: string; w?: true; c?: [number, number]; n?: number; v?: [number, number, number] }
const SKILL_OF: Record<string, Sk> = { K: "attack", KT: "attack", TA: "attack", AE: "attack", AB: "attack", SATT: "set", AST: "set", BHE: "set", P3: "receive", P2: "receive", P1: "receive", P0: "receive", D: "dig", DE: "dig", FBR: "dig", SA: "serve", SI: "serve", SEN: "serve", SEO: "serve", SE: "serve", BS: "block", BA: "block", BT: "block" };
export const skillOfCode = (t: string): Sk | null => SKILL_OF[t] || null;

/** Touches with players filled in from the tapped plays of the same rally: per skill, in order, and only where the
 * counts agree (two digs tapped and two seen). A name the coach picked is never replaced. */
export function namesFromStats(touches: NamedTouch[], playRally: Map<string, [number, number]>, log: LogEntry[]): NamedTouch[] {
  const byRally = new Map<string, { s: Sk; p: string }[]>();
  for (const l of log) {
    if (l.kind !== "stat" || !l.p) continue;
    const s = SKILL_OF[l.t], r = playRally.get(l.id); if (!s || !r) continue;
    const k = r.join("|"); (byRally.get(k) || byRally.set(k, []).get(k)!).push({ s, p: l.p });
  }
  const out = touches.map((t) => ({ ...t }));
  for (const [k, plays] of byRally) {
    const [a, b] = k.split("|").map(Number);
    const seen = out.filter((t) => t.h === "us" && t.t >= a - 0.5 && t.t <= b + 0.5);
    for (const s of new Set(plays.map((x) => x.s))) {
      const tp = plays.filter((x) => x.s === s), st = seen.filter((t) => t.s === s || (s === "attack" && t.s === "over"));
      if (tp.length !== st.length) continue;
      st.forEach((t, i) => { if (!t.p) t.p = tp[i].p; });
    }
  }
  return out;
}
