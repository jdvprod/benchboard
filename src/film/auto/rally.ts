/** From a rally's ball path and players to volleyball plays.
 *  1. Touches: where the ball's velocity jumps (a pass, set, swing, block or dig changes its flight at once; gravity
 *     only bends it a little between two frames).
 *  2. Who touched it: the tracked player whose box (with arms reaching above the head) holds the ball then, and which
 *     side of the net they stand on (their feet, through the court the coach marked).
 *  3. What each touch was, from the order of touches on each side: serve; then receive or dig, set, attack; a touch
 *     at the net right after the other side's attack is a block. The rally goes to whoever serves next.
 *  4. Plays in FloorCall's own codes (kill, ace, pass 3/2/1/0, assist, block, dig and the errors), each with the
 *     video time, for the coach to review before they count. Pure and unit tested. */
import type { BallPt } from "./ballpath";
import { feet, Track, trackAt } from "./tracker";
import { project, Hmg } from "../../motion/movement";
import type { ActionCode } from "../../sports/volleyball/actions";

export type Half = "near" | "far";
export type Skill = "serve" | "receive" | "set" | "attack" | "block" | "dig" | "over";
/** at: where the toucher stood, in court metres (x 0–9 left to right from the camera, y 0 near baseline → 18 far). */
export interface Touch { t: number; x: number; y: number; track: number | null; half: Half | null; netDist: number | null; skill?: Skill; at?: [number, number]; /** found by its sound while the camera lost the ball */ heard?: true }
export interface RallyRead { start: number; end: number; touches: Touch[]; server: Half | null; winner: Half | null; winnerFrom: "next-serve" | "last-touch" | null }

/** The body height in pixels (players' median box height): the yardstick for speeds in this video. */
export const bodyPx = (tracks: Track[]) => { const hs = tracks.flatMap((t) => t.pts.map((p) => p.box[3])).sort((a, b) => a - b); return hs.length ? hs[hs.length >> 1] : 200; };

/** Touches from a ball path. Between touches the ball flies free, so its picture-path is close to a parabola in time
 * (x and y each quadratic). The path is cut into the fewest such arcs that fit it within the detector's noise (dynamic
 * programming over every cut, each arc's fit from running sums), and every cut is a touch. Where the ball first appears
 * is a touch too (the toss, or the serve if the toss wasn't seen). */
export function findTouches(ball: (BallPt | null)[], U: number, opt: { penalty?: number; minPts?: number } = {}): { t: number; x: number; y: number; r: number; dv: number }[] {
  const P = ball.filter((p): p is BallPt => !!p);
  const n = P.length, minPts = opt.minPts ?? 3;
  if (n < minPts) return P.slice(0, 1).map((p) => ({ t: p.t, x: p.x, y: p.y, r: p.r, dv: 0 }));
  const t0 = P[0].t;
  // running sums for least squares: Στ^k (k 0–4), Στ^k·x, Στ^k·y (k 0–2), Σx², Σy²
  const S = Array.from({ length: 11 }, () => new Float64Array(n + 1));
  for (let i = 0; i < n; i++) {
    const tau = P[i].t - t0, x = P[i].x, y = P[i].y, v = [1, tau, tau * tau, tau ** 3, tau ** 4, x, tau * x, tau * tau * x, y, tau * y, tau * tau * y];
    for (let k = 0; k < 11; k++) S[k][i + 1] = S[k][i] + v[k];
  }
  const xx = new Float64Array(n + 1), yy = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) { xx[i + 1] = xx[i] + P[i].x ** 2; yy[i + 1] = yy[i] + P[i].y ** 2; }
  const sum = (k: number, a: number, b: number) => S[k][b + 1] - S[k][a];
  const solve3 = (M: number[][], r: number[]) => { // Cramer's rule, small and well enough conditioned on short arcs
    const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(M); if (Math.abs(D) < 1e-12) return null;
    return [0, 1, 2].map((c) => det(M.map((row, i) => row.map((v, j) => (j === c ? r[i] : v)))) / D);
  };
  const sse = (a: number, b: number) => {
    const M = [[sum(0, a, b), sum(1, a, b), sum(2, a, b)], [sum(1, a, b), sum(2, a, b), sum(3, a, b)], [sum(2, a, b), sum(3, a, b), sum(4, a, b)]];
    const rx = [sum(5, a, b), sum(6, a, b), sum(7, a, b)], ry = [sum(8, a, b), sum(9, a, b), sum(10, a, b)];
    const bx = solve3(M, rx), by = solve3(M, ry);
    if (!bx || !by) return 0;
    return Math.max(0, xx[b + 1] - xx[a] - (bx[0] * rx[0] + bx[1] * rx[1] + bx[2] * rx[2])) + Math.max(0, yy[b + 1] - yy[a] - (by[0] * ry[0] + by[1] * ry[1] + by[2] * ry[2]));
  };
  // the detector's noise, from how far points sit off a straight line through their neighbours
  const dev: number[] = []; for (let i = 1; i + 1 < n; i++) dev.push(Math.hypot(P[i].x - (P[i - 1].x + P[i + 1].x) / 2, P[i].y - (P[i - 1].y + P[i + 1].y) / 2));
  dev.sort((a, b) => a - b);
  const sigma = Math.max(0.012 * U, dev.length ? dev[dev.length >> 1] : 0.012 * U);
  const pen = opt.penalty ?? 40 * sigma * sigma;
  // best[j]: the cheapest way to explain points 0…j-1; a gap longer than 0.6 s always ends an arc
  const best = new Float64Array(n + 1).fill(Infinity), from = new Int32Array(n + 1).fill(-1); best[0] = 0;
  for (let j = minPts; j <= n; j++) for (let i = Math.max(0, j - 400); i <= j - minPts; i++) {
    if (best[i] === Infinity) continue;
    let gap = false; for (let k = i + 1; k < j; k++) if (P[k].t - P[k - 1].t > 0.6) { gap = true; break; }
    if (gap) continue;
    const c = best[i] + sse(i, j - 1) + pen;
    if (c < best[j]) { best[j] = c; from[j] = i; }
  }
  // walk back the cuts (when the end can't be reached in whole arcs, keep what can)
  let j = n; while (j > 0 && best[j] === Infinity) j--;
  const starts: number[] = []; while (j > 0 && from[j] >= 0) { starts.push(from[j]); j = from[j]; }
  // how sharply the velocity changes at each cut (2 frames each side): a touch is sharp, perspective bending is gentle
  const dvAt = (i: number) => {
    const a = P[Math.max(0, i - 2)], b = P[i], c = P[Math.min(n - 1, i + 2)];
    if (a === b || b === c || c.t - a.t > 0.8) return Infinity; // the path's ends and gaps: nothing to compare
    return Math.hypot((c.x - b.x) / (c.t - b.t) - (b.x - a.x) / (b.t - a.t), (c.y - b.y) / (c.t - b.t) - (b.y - a.y) / (b.t - a.t));
  };
  return starts.reverse().map((i) => ({ t: P[i].t, x: P[i].x, y: P[i].y, r: P[i].r, dv: dvAt(i) }));
}

/** How well a player's reach holds the ball at time t (lower is better; null: out of reach). Their box is widened a
 * little and stretched up for arms overhead; sideways distance counts most (a pass is at the waist, a swing above the
 * head); and the ball's size says how far from the camera it is (0.21 m across, about 1/9 of a player's height). */
export function reach(tr: Track, t: number, x: number, y: number, r?: number): { d: number; bh: number } | null {
  const p = trackAt(tr, t); if (!p) return null;
  const [bx, by, bw, bh] = p.box;
  if (x < bx - 0.5 * bw || x > bx + 1.5 * bw || y < by - 0.75 * bh || y > by + bh) return null;
  const top = by - 0.6 * bh, low = by + 0.8 * bh;
  let d = Math.abs(x - (bx + bw / 2)) / bw + (y < top ? (top - y) / bh : y > low ? (y - low) / bh : 0);
  if (r && r > 0) d += 1.5 * Math.abs(Math.log((2 * r) / bh / 0.113));
  return { d, bh };
}
/** Who touched the ball: the player whose reach holds it best. */
export function toucher(tracks: Track[], t: number, x: number, y: number, r?: number, not?: number | null): Track | null {
  let best: Track | null = null, bd = Infinity, alt: Track | null = null, ad = Infinity;
  for (const tr of tracks) {
    const f = reach(tr, t, x, y, r); if (!f) continue;
    if (tr.id === not) { if (f.d < ad) { ad = f.d; alt = tr; } continue; }
    if (f.d < bd) { bd = f.d; best = tr; }
  }
  // nobody touches it twice in a row (a block is the other side's touch): the last toucher only when no one else is near
  return best || alt;
}

/** Which half a player stands in and how far from the net, through the court's homography (court y 0 → 18 m, net at 9). */
export function halfOf(h: Hmg, box: [number, number, number, number]): { half: Half; netDist: number; at: [number, number] } {
  const [fx, fy] = feet(box), [cx, cy] = project(h, fx, fy);
  return { half: cy < 9 ? "near" : "far", netDist: Math.abs(cy - 9), at: [Math.round(cx * 10) / 10, Math.round(cy * 10) / 10] };
}

/** Name every touch in a rally from its order and side. Mutates and returns the touches. */
export function labelTouches(ts: Touch[]): Touch[] {
  // a touch with no side takes the side the rally's order suggests (same side, unless three touches are used up)
  let run = 0;
  for (let i = 0; i < ts.length; i++) {
    if (!ts[i].half) ts[i].half = i === 0 ? null : run >= 3 ? other(ts[i - 1].half) : ts[i - 1].half;
    run = i > 0 && ts[i].half === ts[i - 1].half ? run + 1 : 1;
  }
  // the serve: the first touch (a toss caught as a touch just before it is the same player: drop to one)
  // the toss and the serve are the server's own touches in the first moment: keep only the last of them
  const who = ts.find((x) => x.track != null)?.track ?? null;
  let k = 0;
  while (k + 1 < ts.length && ts[k + 1].t - ts[0].t < 1.5 && (ts[k + 1].track == null || ts[k + 1].track === who) && (ts[k + 1].half == null || ts[k + 1].half === ts[0].half || ts[0].half == null)) k++;
  // …unless the next touch is clearly the other side receiving
  ts.splice(0, k);
  if (!ts.length) return ts;
  ts[0].skill = "serve";
  let prev: Skill = "serve", n = 0;
  for (let i = 1; i < ts.length; i++) {
    const t = ts[i], crossed = t.half !== ts[i - 1].half;
    if (crossed) {
      // straight after the other side's attack, at the net: a block, and the count of three starts after it
      if (prev === "attack" && t.t - ts[i - 1].t < 0.45 && (t.netDist == null || t.netDist < 2.5)) { t.skill = "block"; prev = "block"; n = 0; continue; }
      n = 0;
    }
    n++;
    t.skill = n === 1 ? (prev === "serve" ? "receive" : "dig") : n === 2 ? "set" : "attack";
    // a block touch that stays on the blocker's side is a touch; the next one is still their first
    if (!crossed && prev === "block" && n === 1) t.skill = "dig";
    prev = t.skill;
  }
  // the last touch on a side before the ball goes over, if it wasn't a third touch, still sent it over
  for (let i = 0; i + 1 < ts.length; i++) {
    const a = ts[i], b = ts[i + 1];
    if (a.half !== b.half && b.skill !== "block" && (a.skill === "receive" || a.skill === "dig")) a.skill = "over";
    if (a.half !== b.half && b.skill !== "block" && a.skill === "set") a.skill = "attack"; // a setter's dump or second-ball swing
  }
  return ts;
}
const other = (h: Half | null): Half | null => (h === "near" ? "far" : h === "far" ? "near" : null);

/** The rally's winner from the next rally's server; else a best guess from the last touch (marked as a guess). */
export function winners(rallies: RallyRead[]): RallyRead[] {
  for (let i = 0; i < rallies.length; i++) {
    const r = rallies[i], nx = rallies[i + 1];
    // the next serve says who won, within a set (after a set break the first serve follows other rules)
    if (nx?.server && nx.start - r.end <= 150) { r.winner = nx.server; r.winnerFrom = "next-serve"; continue; }
    const last = r.touches[r.touches.length - 1];
    if (!last?.half) { r.winner = null; r.winnerFrom = null; continue; }
    // the ball wasn't played back: an attack or serve usually won it; anything else usually lost it
    r.winner = last.skill === "attack" || last.skill === "serve" || last.skill === "block" ? last.half : other(last.half);
    r.winnerFrom = "last-touch";
  }
  return rallies;
}

export interface DraftPlay { vt: number; code: ActionCode; half: Half; track: number | null; touch?: number; guess?: boolean }

/** A rally as plays: what each of OUR touches was worth, and exactly one play that scores the point. */
export function playsOf(r: RallyRead, us: Half, rate: (receive: Touch, next: Touch | undefined) => 1 | 2 | 3 = passRating): DraftPlay[] {
  const T = r.touches, mine = (t: Touch) => t.half === us, guess = r.winnerFrom !== "next-serve" || undefined;
  // the point: which touch it belongs to and its code (ours: K, SA, BS…; theirs, as team plays: OK, OA, OE, TP)
  let end: { i: number; code: ActionCode } | null = null;
  const li = T.length - 1, L = T[li], W = r.winner;
  if (L && W) {
    const lw = L.half === W;
    const pi = (() => { for (let k = li - 1; k >= 0; k--) if (T[k].skill === "attack" || T[k].skill === "over") return k; return -1; })();
    if (L.skill === "serve") end = { i: li, code: lw ? (mine(L) ? "SA" : "OA") : mine(L) ? "SE" : "OE" };
    else if (L.skill === "attack" || L.skill === "over") end = { i: li, code: lw ? (mine(L) ? "K" : "OK") : mine(L) ? "AE" : "OE" };
    else if (L.skill === "block") {
      if (lw) end = mine(L) ? { i: li, code: "BS" } : pi >= 0 && mine(T[pi]) ? { i: pi, code: "AB" } : { i: li, code: "TP" };
      else end = pi >= 0 && mine(T[pi]) ? { i: pi, code: "KT" } : { i: li, code: mine(L) ? "OK" : "OE" };
    } else if (lw) end = { i: li, code: mine(L) ? "UP" : "TP" };
    else if (mine(L)) end = { i: li, code: L.skill === "receive" ? "P0" : L.skill === "set" ? "BHE" : "DE" }; // our error is their point
    else {
      // they couldn't handle our serve or swing: our ace or kill (not "their error")
      const k = (() => { for (let j = li - 1; j >= 0; j--) if (T[j].half !== L.half) return j; return -1; })();
      const c = k >= 0 ? T[k] : null;
      end = c && mine(c) && c.skill === "serve" && L.skill === "receive" ? { i: k, code: "SA" }
        : c && mine(c) && (c.skill === "attack" || c.skill === "over") && L.skill !== "set" ? { i: k, code: "K" } : { i: li, code: "OE" };
    }
  }
  const out: DraftPlay[] = [];
  const add = (i: number, code: ActionCode) => out.push({ vt: T[i].t, code, half: T[i].half || us, track: T[i].track, touch: i, guess });
  for (let i = 0; i < T.length; i++) {
    const t = T[i], isEnd = end && end.i === i;
    // the scoring play replaces this touch's own code when it is ours (K for the attack, P0 for the pass…)
    if (isEnd && (mine(t) || ["AB", "KT"].includes(end!.code))) { add(i, end!.code); continue; }
    if (mine(t)) switch (t.skill) {
      case "serve": add(i, "SI"); break;
      case "receive": add(i, ("P" + rate(t, T[i + 1])) as ActionCode); break;
      case "dig": add(i, "D"); break;
      case "over": add(i, "OVP"); break;
      case "set": add(i, end && end.i === i + 1 && (end.code === "K" || end.code === "KT") ? "AST" : "SATT"); break;
      case "attack": add(i, "TA"); break;
      case "block": add(i, "BT"); break;
    }
    if (isEnd && !mine(t)) add(i, end!.code); // their kill, ace or error, as a team play
  }
  return out;
}

/** Pass quality from where the set was taken: near the net and right of middle is a 3. */
export function passRating(_receive: Touch, next: Touch | undefined): 1 | 2 | 3 {
  if (!next || next.half !== _receive.half || next.skill !== "set") return 1;
  const d = next.netDist ?? 3;
  return d <= 2 ? 3 : d <= 3.5 ? 2 : 1;
}
