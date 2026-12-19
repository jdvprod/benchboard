/** Movement from game or practice film, like the wearables (VERT) and tracking systems the pros use, but from one
 * phone on a tripod: the coach taps the four corners of one half of the court and the player, and this works out
 * how far she moved, how fast, and how many times (and how high) she jumped. Pure and unit tested.
 *
 * Feet are mapped to the floor with a homography from the four corners. Jumps are bumps in the feet and hips
 * against their own running median (a steady run toward or away from the camera is a straight trend, so it cancels),
 * timed for hang time. Beta: one camera can't see through other players, so it says when it lost her. */
import { G, L, type Pt } from "./mechanics";

export type Hmg = number[]; // 3x3, row-major, h[8] = 1
export interface MFrame { t: number; poses: (Pt | null)[][] }
export interface MoveStats { ok: boolean; reason?: string; distance: number; top: number; avg: number; jumps: { t: number; height: number }[]; seen: number; path: [number, number][]; lost: number }

/** Homography taking the four image points to the four floor points (meters). */
export function homography(src: [number, number][], dst: [number, number][]): Hmg | null {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; }
  }
  return [...A.map((r, i) => r[8] / r[i]), 1];
}
export function project(h: Hmg, x: number, y: number): [number, number] {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

const vis = (p: Pt | null | undefined): p is Pt => !!p && (p[2] == null || p[2] >= 0.3);
/** Where a pose stands: between the ankles (or the one we can see). */
export function feetOf(k: (Pt | null)[]): [number, number] | null {
  const a = k[L.lAn], b = k[L.rAn];
  return vis(a) && vis(b) ? [(a[0] + b[0]) / 2, Math.max(a[1], b[1])] : vis(a) ? [a[0], a[1]] : vis(b) ? [b[0], b[1]] : null;
}
const sizeOf = (k: (Pt | null)[]) => { const n = k[L.nose], f = feetOf(k); return vis(n) && f ? Math.hypot(n[0] - f[0], n[1] - f[1]) / 0.87 : NaN; };

/** Follows one player from where she was tapped (in frame `from`), forward to the end and back to the start:
 * each frame, the pose whose feet are nearest her last spot. */
export function follow(frames: MFrame[], start: [number, number], from = 0): ((Pt | null)[] | null)[] {
  const i0 = Math.max(0, Math.min(frames.length - 1, from));
  const fwd = followRun(frames.slice(i0), start), back = followRun(frames.slice(0, i0 + 1).reverse(), start).reverse();
  return [...back.slice(0, i0), ...fwd];
}
function followRun(frames: MFrame[], start: [number, number]): ((Pt | null)[] | null)[] {
  let last = start, size = NaN;
  return frames.map((f) => {
    let best: (Pt | null)[] | null = null, bd = Infinity;
    for (const k of f.poses) { const p = feetOf(k); if (!p) continue; const d = Math.hypot(p[0] - last[0], p[1] - last[1]); if (d < bd) { bd = d; best = k; } }
    const lim = Number.isFinite(size) ? 0.9 * size : Infinity;
    if (!best || bd > lim) return null;
    const s = sizeOf(best); if (Number.isFinite(s)) size = Number.isFinite(size) ? 0.8 * size + 0.2 * s : s;
    last = feetOf(best)!;
    return best;
  });
}

const median = (xs: number[]) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

/** Distance, speed and jumps for one followed player. `h` maps image to floor meters. */
export function movement(frames: MFrame[], track: ((Pt | null)[] | null)[], h: Hmg): MoveStats {
  const n = frames.length, seen = track.filter(Boolean).length;
  const none = (reason: string): MoveStats => ({ ok: false, reason, distance: 0, top: 0, avg: 0, jumps: [], seen, path: [], lost: n - seen });
  if (n < 10) return none("The clip is too short.");
  if (seen / n < 0.5) return none("Lost the player for most of the clip. Pick a clip where they stay in view, or tap them again.");
  const T = frames.map((f) => f.t), fps = (n - 1) / Math.max(1e-6, T[n - 1] - T[0]);
  const footY = track.map((k) => { if (!k) return NaN; let y = -Infinity; for (const j of [L.lAn, L.rAn, L.lHeel, L.rHeel, L.lToe, L.rToe]) { const p = k[j]; if (vis(p)) y = Math.max(y, p[1]); } return Number.isFinite(y) ? y : NaN; });
  const hipY = track.map((k) => { if (!k) return NaN; const a = k[L.lHip], b = k[L.rHip]; return vis(a) && vis(b) ? (a[1] + b[1]) / 2 : vis(a) ? a[1] : vis(b) ? b[1] : NaN; });
  const size = track.map((k) => (k ? sizeOf(k) : NaN)), body = median(size);
  // jumps: feet and hips both clearly above their own running median
  const w = Math.max(3, Math.round(0.8 * fps)), thr = 0.05;
  const rise = (ys: number[], i: number) => { const m = median(ys.slice(Math.max(0, i - w), i + w + 1)); return (m - ys[i]) / (Number.isFinite(size[i]) ? size[i] : body); };
  const air = footY.map((_, i) => Number.isFinite(footY[i]) && rise(footY, i) > thr && rise(hipY, i) > thr * 0.6);
  const jumps: { t: number; height: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (!air[i]) continue; let j = i; while (j + 1 < n && air[j + 1]) j++;
    const fm = T[Math.min(n - 1, j + 1)] - T[Math.max(0, i - 1)] - 1 / fps, thrM = thr * 1.7;
    const ft = (fm + Math.sqrt(fm * fm + (16 * thrM) / G)) / 2;
    if (fm >= 0.1 && ft <= 1.1) jumps.push({ t: T[i], height: (G * ft * ft) / 8 });
    i = j;
  }
  // floor path from the feet, held still while airborne, smoothed over about a fifth of a second
  const raw: ([number, number] | null)[] = track.map((k, i) => { if (!k || air[i]) return null; const f = feetOf(k); return f ? project(h, f[0], f[1]) : null; });
  for (let i = 0; i < n; i++) if (!raw[i] && i > 0) raw[i] = raw[i - 1];
  const sw = Math.max(1, Math.round(0.1 * fps)), path: [number, number][] = [], pt: number[] = [];
  for (let i = 0; i < n; i++) {
    let sx = 0, sy = 0, c = 0;
    for (let j = Math.max(0, i - sw); j <= Math.min(n - 1, i + sw); j++) { const p = raw[j]; if (p) { sx += p[0]; sy += p[1]; c++; } }
    if (c) { path.push([sx / c, sy / c]); pt.push(T[i]); }
  }
  let distance = 0; for (let i = 1; i < path.length; i++) { const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]); if (d > 0.004) distance += d; }
  let top = 0;
  for (let i = 0, j = 0; i < path.length; i++) { while (j < path.length && pt[j] - pt[i] < 0.5) j++; if (j < path.length) top = Math.max(top, Math.hypot(path[j][0] - path[i][0], path[j][1] - path[i][1]) / (pt[j] - pt[i])); }
  const dur = pt.length > 1 ? pt[pt.length - 1] - pt[0] : 0;
  return { ok: true, distance, top, avg: dur ? distance / dur : 0, jumps, seen, path, lost: n - seen };
}
