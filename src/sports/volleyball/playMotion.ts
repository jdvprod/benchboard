/** How a play moves over time. A play runs from k = 0 to 1 (about four seconds for a full rally play). Each player
 * either has a simple route (to, bending through via) or timed waypoints (keys: [x, y, k]) joined by a smooth curve;
 * hitters can jump (lifted in a real hang-time arc); the ball flies between contacts on arcs. Pure, so tests can
 * check that nobody teleports and that the ball arrives where the hitter is. */
import type { Play, Spot } from "./playbook";

type XY = [number, number];
const ease = (f: number) => f * f * (3 - 2 * f);
const clamp01 = (f: number) => Math.max(0, Math.min(1, f));

/** A straight or bent route (the old style), from start to `to` through `via`, at fraction f. */
export function bend(x: number, y: number, to: XY, via: XY | null | undefined, f: number): XY {
  if (!via) return [x + (to[0] - x) * f, y + (to[1] - y) * f];
  const cx = 2 * via[0] - (x + to[0]) / 2, cy = 2 * via[1] - (y + to[1]) / 2, a = (1 - f) * (1 - f), b = 2 * (1 - f) * f, c = f * f;
  return [a * x + b * cx + c * to[0], a * y + b * cy + c * to[1]];
}

/** Catmull-Rom point between p1 and p2. */
function cr(p0: XY, p1: XY, p2: XY, p3: XY, u: number): XY {
  const u2 = u * u, u3 = u2 * u;
  const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
  return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
}

/** Every waypoint with its time, start included. */
function timeline(s: Spot): [number, number, number][] {
  const out: [number, number, number][] = [[s.x, s.y, s.t0 ?? 0]];
  for (const k of s.keys || []) out.push([k[0], k[1], Math.max(out[out.length - 1][2], k[2])]);
  return out;
}

/** Where a player is at time k (0–1), and how high she is off the floor. */
export function spotAt(s: Spot, k: number, hasTimeline: boolean): { x: number; y: number; z: number; moving: boolean } {
  let x = s.x, y = s.y, moving = false;
  if (s.keys?.length) {
    const T = timeline(s), n = T.length;
    if (k <= T[0][2]) { x = T[0][0]; y = T[0][1]; }
    else if (k >= T[n - 1][2]) { x = T[n - 1][0]; y = T[n - 1][1]; }
    else {
      let i = 0; while (i < n - 2 && k > T[i + 1][2]) i++;
      const a = T[i], b = T[i + 1], span = b[2] - a[2] || 1, f = clamp01((k - a[2]) / span);
      const still = (p: [number, number, number], q: [number, number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.05;
      // ease in where she starts from a stop, ease out where she stops; keep speed through a waypoint she runs past
      const stopA = i === 0 || still(T[i - 1], a), stopB = i === n - 2 || still(b, T[i + 2]);
      const u = stopA && stopB ? ease(f) : stopA ? f * f * (2 - f) : stopB ? f * (1 + f - f * f) : f;
      const p0 = T[Math.max(0, i - 1)], p3 = T[Math.min(n - 1, i + 2)];
      [x, y] = cr([p0[0], p0[1]], [a[0], a[1]], [b[0], b[1]], [p3[0], p3[1]], clamp01(u));
      moving = !still(a, b);
    }
  } else if (s.to) {
    // simple routes run over the middle of a timed play, or over the whole run of a positions-only play
    const [a, b] = hasTimeline ? [0.1, 0.6] : [0, 1], f = clamp01((k - a) / (b - a));
    [x, y] = bend(s.x, s.y, s.to, s.via, ease(f)); moving = f > 0 && f < 1;
  }
  let z = 0;
  if (s.jump != null) { const f = (k - s.jump) / JUMP_AIR; if (f > 0 && f < 1) z = 4 * JUMP_H * f * (1 - f); }
  return { x, y, z, moving };
}
export const JUMP_AIR = 0.14, JUMP_H = 0.75;

/** The ball at time k: on the floor-to-floor arcs between its keyframes (x, y, z, k, extra arc height). */
export function ballAt(p: Play, k: number): [number, number, number] | null {
  const F = p.flight;
  if (!F?.length) return p.ball || null;
  if (k <= F[0][3]) return [F[0][0], F[0][1], F[0][2]];
  for (let i = 0; i < F.length - 1; i++) {
    const a = F[i], b = F[i + 1];
    if (k <= b[3]) {
      const f = clamp01((k - a[3]) / (b[3] - a[3] || 1)), arc = b[4] ?? 0;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f + 4 * arc * f * (1 - f)];
    }
  }
  const l = F[F.length - 1]; return [l[0], l[1], l[2]];
}

/** Points along a player's whole route, for drawing it on the floor. */
export function routePts(s: Spot, hasTimeline: boolean, n = 28): XY[] {
  if (!s.keys?.length && !s.to) return [];
  const T = s.keys?.length ? timeline(s) : null, a = T ? T[0][2] : 0, b = T ? T[T.length - 1][2] : 1;
  const out: XY[] = [];
  for (let i = 0; i <= n; i++) { const k = T ? a + ((b - a) * i) / n : hasTimeline ? 0.1 + 0.5 * (i / n) : i / n; const q = spotAt(s, k, hasTimeline); out.push([q.x, q.y]); }
  return out;
}

/** Seconds for one run of a play at normal speed. */
export const playSeconds = (p: Play) => p.dur ?? (p.flight?.length || p.spots.some((s) => s.keys?.length) ? 4.2 : 1.6);
export const timed = (p: Play) => !!(p.flight?.length || p.spots.some((s) => s.keys?.length));
