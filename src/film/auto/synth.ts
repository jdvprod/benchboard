/** Synthetic rallies for testing the film reader: a court seen from a camera behind one baseline, twelve players,
 * and a ball flying between scripted touches. Returns what a detector would report each frame (with misses, noise and
 * a ball sitting in a cart), and the truth. */
import { homography, project, Hmg } from "../../motion/movement";
import type { FrameSeen } from "./pipeline";
import type { Half, Skill } from "./rally";

// court meters (x across 0–9, y along 0–18, net at y = 9; near baseline y = 0) to image pixels, 1920×1080
export const IMG_CORNERS: [number, number][] = [[230, 960], [1690, 960], [1390, 330], [530, 330]]; // near-left, near-right, far-right, far-left
const COURT: [number, number][] = [[0, 0], [9, 0], [9, 18], [0, 18]];
export const toImage: Hmg = homography(COURT, IMG_CORNERS)!;
export const toCourt: Hmg = homography(IMG_CORNERS, COURT)!;
/** Pixels per meter of height at a spot on the court (things far away look smaller). */
const scaleAt = (x: number, y: number) => { const [, a] = project(toImage, x, y), [, b] = project(toImage, x, y + 0.5); return Math.abs(a - b) * 2 * 1.9; };
const img = (x: number, y: number, hgt: number): [number, number] => { const [u, v] = project(toImage, x, y); return [u, v - hgt * scaleAt(x, y)]; };

export interface Step { who: number; at: [number, number]; h: number; skill: Skill; dt: number }
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** Players: 0–5 near side, 6–11 far side, standing at base spots (meters). */
const BASE: [number, number][] = [[1.5, 2], [4.5, 2], [7.5, 2], [1.5, 6.5], [4.5, 6.5], [7.5, 6.5], [7.5, 16], [4.5, 16], [1.5, 16], [7.5, 11.5], [4.5, 11.5], [1.5, 11.5]];

/** A rally: who touches it where and at what height; the ball flies between them; after the last touch it lands at `land`. */
export function synthRally(steps: Step[], land: [number, number], opt: { fps?: number; t0?: number; miss?: number; noise?: number; seed?: number } = {}): { frames: FrameSeen[]; truth: { t: number; who: number; skill: Skill; half: Half }[] } {
  const fps = opt.fps ?? 30, t0 = opt.t0 ?? 0, miss = opt.miss ?? 0.08, noise = opt.noise ?? 2; seed = opt.seed ?? 7;
  // touch times
  const times: number[] = []; let t = t0 + 0.6;
  for (const s of steps) { t += s.dt; times.push(t); }
  const endT = times[times.length - 1] + 1.0;
  // where each player is at time t: their base spot, walking to their touch spot around their touch
  const spot = (p: number, tt: number): [number, number] => {
    const k = steps.findIndex((s, i) => s.who === p && Math.abs(times[i] - tt) < (s.skill === "serve" ? 3 : 0.9));
    if (k < 0) return BASE[p];
    const w = steps[k].skill === "serve" ? (tt <= times[k] + 0.3 ? 1 : Math.max(0, 1 - (tt - times[k] - 0.3) / 1.2)) : Math.max(0, 1 - Math.abs(times[k] - tt) / 0.9);
    return [BASE[p][0] + (steps[k].at[0] - BASE[p][0]) * w, BASE[p][1] + (steps[k].at[1] - BASE[p][1]) * w];
  };
  // the ball: straight in x/y between touch spots, a parabola in height (peak above both ends)
  const legs = steps.map((s, i) => { const n = steps[i + 1]; return { a: s, b: n ? { at: n.at, h: n.h } : { at: land, h: 0.1 }, t1: times[i], t2: n ? times[i + 1] : times[i] + 0.9 }; });
  // the server's toss: up from the hand and back down to the contact
  if (steps[0]?.skill === "serve") legs.unshift({ a: { ...steps[0], h: 1.4, skill: "set" as Skill }, b: { at: steps[0].at, h: steps[0].h }, t1: times[0] - 0.7, t2: times[0] });
  const ballAt = (tt: number): [number, number, number] | null => {
    const L = legs.find((l) => tt >= l.t1 && tt <= l.t2); if (!L) return null;
    const u = (tt - L.t1) / (L.t2 - L.t1), x = L.a.at[0] + (L.b.at[0] - L.a.at[0]) * u, y = L.a.at[1] + (L.b.at[1] - L.a.at[1]) * u;
    // real flight: height under gravity, from the start height to the end height in the leg's time
    const T = L.t2 - L.t1, g = 9.81, ha = L.a.h, hb = L.b.h;
    return [x, y, ha + (hb - ha + (g * T * T) / 2) * u - ((g * T * T) / 2) * u * u];
  };
  const frames: FrameSeen[] = [];
  for (let tt = t0; tt <= endT; tt += 1 / fps) {
    const people = BASE.map((_, p) => {
      const [x, y] = spot(p, tt), hpx = 1.85 * scaleAt(x, y), wpx = hpx * 0.38;
      // attackers and blockers jump: off the floor by up to 0.6 m around their touch
      const k = steps.findIndex((s, i) => s.who === p && (s.skill === "attack" || s.skill === "block") && Math.abs(times[i] - tt) < 0.35);
      const air = k < 0 ? 0 : 0.6 * (1 - Math.abs(times[k] - tt) / 0.35);
      const [fx, fy] = img(x, y, air);
      return { box: [fx - wpx / 2 + (rnd() - 0.5) * noise, fy - hpx + (rnd() - 0.5) * noise, wpx, hpx] as [number, number, number, number], score: tt > t0 && rnd() < 0.1 ? 0.3 : 0.85 };
    });
    const balls = [{ x: 1810, y: 1000, r: 9, s: 0.6 }]; // a ball in the cart by the bench
    const b = ballAt(tt);
    if (b && rnd() > miss) { const [u, v] = img(b[0], b[1], b[2]); balls.push({ x: u + (rnd() - 0.5) * noise, y: v + (rnd() - 0.5) * noise, r: 0.21 / 2 * scaleAt(b[0], b[1]), s: 0.5 + rnd() * 0.4 }); }
    frames.push({ t: Math.round(tt * 1000) / 1000, people, balls });
  }
  return { frames, truth: steps.map((s, i) => ({ t: times[i], who: s.who, skill: s.skill, half: s.who < 6 ? "near" : "far" })) };
}

/** A typical side-out rally: near serves, far passes, sets and attacks, near digs, sets and puts it away. */
export const SIDEOUT: Step[] = [
  { who: 0, at: [1.5, -1], h: 2.6, skill: "serve", dt: 0.4 },
  { who: 7, at: [4.5, 15], h: 0.8, skill: "receive", dt: 1.3 },
  { who: 9, at: [6.5, 10], h: 2.4, skill: "set", dt: 1.1 },
  { who: 11, at: [1.5, 10.3], h: 3.0, skill: "attack", dt: 1.0 },
  { who: 3, at: [2.5, 4.5], h: 0.6, skill: "dig", dt: 0.5 },
  { who: 5, at: [6.5, 8.2], h: 2.5, skill: "set", dt: 1.2 },
  { who: 4, at: [3.5, 8.0], h: 3.0, skill: "attack", dt: 1.0 },
];
