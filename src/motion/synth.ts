/** Synthetic athletes for tests and the demo: a side-view skeleton doing a spike approach and jump, or a pass,
 * built from a few keyframes with real limb lengths (knees solved from hip and ankle), so the analysis can be
 * checked against known answers (hang time, knee bend, approach speed). Pixels, y down, MediaPipe numbering. */
import type { PoseFrame, Pt } from "./mechanics";

const B = 600, GROUND = 900, THIGH = 0.245 * B, SHIN = 0.245 * B, UP = 0.17 * B, FORE = 0.16 * B;
export const SYNTH = { bodyPx: B / 0.87 * 0.87, heightM: 1.7, ground: GROUND };
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const ease = (f: number) => f * f * (3 - 2 * f);

function knee(h: [number, number], a: [number, number], dir: number): [number, number] {
  const dx = a[0] - h[0], dy = a[1] - h[1], d = Math.min(Math.hypot(dx, dy), THIGH + SHIN - 0.01);
  const th = Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d)))), base = Math.atan2(dy, dx);
  const c1: [number, number] = [h[0] + THIGH * Math.cos(base + th), h[1] + THIGH * Math.sin(base + th)], c2: [number, number] = [h[0] + THIGH * Math.cos(base - th), h[1] + THIGH * Math.sin(base - th)];
  return (c1[0] - h[0]) * dir > (c2[0] - h[0]) * dir ? c1 : c2;
}
/** Arm from the shoulder with the upper arm and forearm pointing at the given angles (radians, 0 = forward, -π/2 = up). */
function arm(s: [number, number], a1: number, a2: number, dir: number): [[number, number], [number, number]] {
  const e: [number, number] = [s[0] + UP * Math.cos(a1) * dir, s[1] + UP * Math.sin(a1)];
  return [e, [e[0] + FORE * Math.cos(a2) * dir, e[1] + FORE * Math.sin(a2)]];
}

interface Key { hx: number; hy: number; feetY: number; stride: number; r: [number, number]; l: [number, number] }
function pose(k: Key, dir: number): (Pt | null)[] {
  const out: (Pt | null)[] = Array.from({ length: 33 }, () => null);
  const h: [number, number] = [k.hx, k.hy], sh: [number, number] = [k.hx + 0.03 * B * dir, k.hy - 0.29 * B];
  const P = (i: number, p: [number, number]) => { out[i] = [p[0], p[1], 0.95]; };
  P(0, [k.hx + 0.07 * B * dir, k.hy - 0.38 * B]);
  P(11, sh); P(12, [sh[0] + 2, sh[1]]); P(23, h); P(24, [h[0] + 2, h[1]]);
  const [le, lw] = arm(sh, k.l[0], k.l[1], dir), [re, rw] = arm([sh[0] + 2, sh[1]], k.r[0], k.r[1], dir);
  P(13, le); P(15, lw); P(14, re); P(16, rw);
  for (const [s, an, kn, he, to] of [[-1, 27, 25, 29, 31], [1, 28, 26, 30, 32]] as const) {
    const a: [number, number] = [k.hx + s * k.stride * dir, k.feetY - 0.03 * B], kk = knee(h, a, dir);
    P(kn, kk); P(an, a); P(he, [a[0] - 0.04 * B * dir, a[1] + 0.02 * B]); P(to, [a[0] + 0.06 * B * dir, a[1] + 0.03 * B]);
  }
  return out;
}

const STAND = GROUND - 0.03 * B - 0.49 * B; // hip height standing tall
const DOWN: [number, number] = [Math.PI / 2 - 0.15, Math.PI / 2 - 0.1], BACK: [number, number] = [Math.PI - 0.5, Math.PI - 0.3];

/** A spike: approach at `speed` m/s, plant, then `flight` seconds in the air, contacting at the top, landing soft. */
export function synthAttack(opt: { fps?: number; flight?: number; speed?: number; dir?: 1 | -1 } = {}): PoseFrame[] {
  const fps = opt.fps || 60, flight = opt.flight ?? 0.6, speed = opt.speed ?? 3.6, dir = opt.dir ?? 1, mpp = 1.7 / B;
  const tPlant = 1.0, tTake = tPlant + 0.16, tLand = tTake + flight, tEnd = tLand + 0.6, vx = speed / mpp;
  const v0 = (9.81 * flight) / 2 / mpp, g = 9.81 / mpp;
  const out: PoseFrame[] = [];
  let x = 200;
  for (let i = 0; i * (1 / fps) <= tEnd; i++) {
    const t = i / fps, dt = 1 / fps;
    let k: Key;
    if (t < tPlant) {
      const f = t / tPlant; x += dir * vx * dt * (0.6 + 0.6 * f);
      const swing = ease(Math.min(1, Math.max(0, (f - 0.6) / 0.4)));
      const a: [number, number] = [lerp(DOWN[0], BACK[0], swing), lerp(DOWN[1], BACK[1], swing)];
      k = { hx: x, hy: STAND + 0.1 * B * ease(f), feetY: GROUND, stride: 0.12 * B * Math.sin(t * 9), r: a, l: a };
    } else if (t < tTake) {
      const f = (t - tPlant) / (tTake - tPlant); x += dir * vx * dt * 0.3;
      const a: [number, number] = [lerp(BACK[0], -1.3, ease(f)), lerp(BACK[1], -1.4, ease(f))];
      k = { hx: x, hy: lerp(STAND + 0.15 * B, STAND - 0.02 * B, ease(f)), feetY: GROUND, stride: 0.08 * B, r: a, l: a };
    } else if (t < tLand) {
      const s = t - tTake, rise = v0 * s - (g * s * s) / 2, f = s / flight; x += dir * vx * dt * 0.15;
      const cock = f < 0.45, hit = f >= 0.45 && f < 0.6;
      const r: [number, number] = cock ? [-0.35 - 0.6, -2.4] : hit ? [-1.45, -1.4] : [0.6, 1.2];
      const l: [number, number] = f < 0.5 ? [-1.25, -1.35] : [1.0, 1.3];
      k = { hx: x, hy: STAND - 0.02 * B - rise, feetY: GROUND - rise - 0.01 * B, stride: 0.04 * B, r, l };
    } else {
      const f = Math.min(1, (t - tLand) / 0.25);
      k = { hx: x, hy: STAND + 0.2 * B * Math.sin(Math.min(1, f) * Math.PI / 2) * (t - tLand < 0.45 ? 1 : 0.6), feetY: GROUND, stride: 0.1 * B, r: DOWN, l: DOWN };
    }
    out.push({ t, k: pose(k, dir) });
  }
  return out;
}

/** A forearm pass: shuffle in, stop, low with straight arms together at the waist. */
export function synthPass(opt: { fps?: number; tall?: boolean } = {}): PoseFrame[] {
  const fps = opt.fps || 30, out: PoseFrame[] = [];
  let x = 300;
  for (let i = 0; i * (1 / fps) <= 2; i++) {
    const t = i / fps; if (t < 0.8) x += (1.5 / (1.7 / B)) / fps;
    const f = Math.min(1, Math.max(0, (t - 0.8) / 0.4)), low = opt.tall ? 0.02 : 0.11;
    const arms: [number, number] = [lerp(DOWN[0], 0.85, f), lerp(DOWN[1], 0.85, f)];
    out.push({ t, k: pose({ hx: x, hy: STAND + low * B, feetY: GROUND, stride: 0.14 * B, r: arms, l: arms }, 1) });
  }
  return out;
}
