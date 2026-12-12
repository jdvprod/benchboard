/** Ball speed from one phone's film: how fast a serve or a swing left the hand.
 *
 * The four court corners the coach taps give more than the floor: with square pixels and the lens centred (true of
 * phone and camcorder video), the floor's homography fixes the whole camera, its focal length, where it sits and
 * which way it points (Zhang's method). So each pixel becomes a ray in the gym. Where the ball was at contact is then
 * where that ray passes the hitter (the vertical line above where the hitter stood), which gives the contact height
 * as well as the spot; the same for where the other side played it.
 *
 * Between those two points the ball flies under gravity and air drag (a volleyball: 270 g, 21 cm, drag coefficient
 * about 0.25 at these speeds). With both ends and the flight time known, exactly one launch velocity fits, found by
 * shooting; its size is the speed off the hand. The average speed over the flight is reported too (what a radar gun
 * at the far end would not show, but what's easiest to compare).
 *
 * Every number carries an honest range: the same calculation with the contact a frame earlier or later and the spots
 * half a body-width off. Faster video (60 fps) and a camera high behind the end line make the range tighter.
 * Pure, so it's unit tested against a simulated camera and known throws. */
import { homography, Hmg } from "../../motion/movement";

export type V3 = [number, number, number];
const COURT: [number, number][] = [[0, 0], [9, 0], [9, 18], [0, 18]];
export const BALL = { m: 0.27, d: 0.21, cd: 0.25, rho: 1.2, g: 9.81 };
const K_DRAG = (0.5 * BALL.rho * BALL.cd * Math.PI * (BALL.d / 2) ** 2) / BALL.m; // per metre

export interface Camera { K: number[][]; R: number[][]; t: V3; C: V3; f: number }

/** The camera from the court's four corners in the picture (near-left, near-right, far-right, far-left), with the
 * picture's size. Null when the corners can't come from a real camera. */
export function cameraFromCorners(corners: [number, number][], w: number, h: number): Camera | null {
  const G = homography(COURT, corners); if (!G) return null;
  const cx = w / 2, cy = h / 2;
  const col = (i: number): V3 => [G[i] - cx * G[6 + i], G[3 + i] - cy * G[6 + i], G[6 + i]]; // principal point moved to 0,0
  const g1 = col(0), g2 = col(1), g3 = col(2);
  let f2 = -(g1[0] * g2[0] + g1[1] * g2[1]) / (g1[2] * g2[2]);
  if (!(f2 > 0) || !Number.isFinite(f2)) { const den = g1[2] ** 2 - g2[2] ** 2; f2 = den ? -(g1[0] ** 2 + g1[1] ** 2 - g2[0] ** 2 - g2[1] ** 2) / den : NaN; }
  if (!(f2 > 0) || !Number.isFinite(f2)) return null;
  const f = Math.sqrt(f2);
  const a1: V3 = [g1[0] / f, g1[1] / f, g1[2]], a2: V3 = [g2[0] / f, g2[1] / f, g2[2]], a3: V3 = [g3[0] / f, g3[1] / f, g3[2]];
  const lam = 2 / (norm(a1) + norm(a2));
  let r1 = scale(a1, lam), r2 = scale(a2, lam), t = scale(a3, lam);
  if (t[2] < 0) { r1 = scale(r1, -1); r2 = scale(r2, -1); t = scale(t, -1); } // the court is in front of the camera
  let r3 = cross(r1, r2);
  // tidy the rotation (r1 and r2 are only nearly at right angles in a real picture)
  r2 = norm1(cross(r3, r1)); r1 = norm1(r1); r3 = norm1(cross(r1, r2));
  let R = [[r1[0], r2[0], r3[0]], [r1[1], r2[1], r3[1]], [r1[2], r2[2], r3[2]]];
  let C = scale(mulT(R, t), -1);
  // up is the side of the floor the camera is on
  if (C[2] < 0) { R = R.map((row) => [row[0], row[1], -row[2]]); C = scale(mulT(R, t), -1); }
  return { K: [[f, 0, cx], [0, f, cy], [0, 0, 1]], R, t, C, f };
}

/** A gym point (metres; z up) in the picture. */
export function toPixel(cam: Camera, p: V3): [number, number] {
  const q = add(mul(cam.R, p), cam.t);
  return [cam.K[0][0] * q[0] / q[2] + cam.K[0][2], cam.K[1][1] * q[1] / q[2] + cam.K[1][2]];
}
/** Where the ball was: on the ray through its pixel, at its closest to the vertical line above (x, y) on the floor. */
export function ballAbove(cam: Camera, px: [number, number], foot: [number, number]): V3 {
  const dc: V3 = [(px[0] - cam.K[0][2]) / cam.f, (px[1] - cam.K[1][2]) / cam.f, 1];
  const d = norm1(mulT(cam.R, dc)), o = cam.C;
  // closest points between the ray o + s·d and the line (fx, fy, 0) + u·(0,0,1)
  const w0: V3 = [o[0] - foot[0], o[1] - foot[1], o[2]];
  const b = d[2], dd = 1 - b * b; // d·d = 1, e·e = 1, d·e = b
  if (dd < 1e-6) return [foot[0], foot[1], 2.5];
  const s = (b * w0[2] - (d[0] * w0[0] + d[1] * w0[1] + d[2] * w0[2])) / dd;
  const p = add(o, scale(d, s));
  return [p[0], p[1], Math.max(0.1, Math.min(4.5, p[2]))];
}

/** Fly a ball from p0 at v0 for T seconds under gravity and drag (small steps). */
export function fly(p0: V3, v0: V3, T: number, dt = 0.002): V3 {
  let p = p0.slice() as V3, v = v0.slice() as V3;
  for (let t = 0; t < T - 1e-9; t += dt) {
    const h = Math.min(dt, T - t), s = norm(v), a: V3 = [-K_DRAG * s * v[0], -K_DRAG * s * v[1], -BALL.g - K_DRAG * s * v[2]];
    // midpoint step: plenty for a second of flight
    const vm: V3 = add(v, scale(a, h / 2)), sm = norm(vm), am: V3 = [-K_DRAG * sm * vm[0], -K_DRAG * sm * vm[1], -BALL.g - K_DRAG * sm * vm[2]];
    p = add(p, scale(vm, h)); v = add(v, scale(am, h));
  }
  return p;
}
/** The one launch velocity that takes the ball from p0 to p1 in T seconds (Newton's method on the landing miss). */
export function launch(p0: V3, p1: V3, T: number): V3 | null {
  if (!(T > 0.05)) return null;
  let v: V3 = [(p1[0] - p0[0]) / T, (p1[1] - p0[1]) / T, (p1[2] - p0[2]) / T + (BALL.g * T) / 2]; // no-drag guess
  for (let it = 0; it < 25; it++) {
    const miss = sub(fly(p0, v, T), p1); if (norm(miss) < 1e-4) return v;
    const J: number[][] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], e = 1e-3;
    for (let k = 0; k < 3; k++) { const vk = v.slice() as V3; vk[k] += e; const d = scale(sub(sub(fly(p0, vk, T), p1), miss), 1 / e); for (let r = 0; r < 3; r++) J[r][k] = d[r]; }
    const step = solve3(J, miss); if (!step) return null;
    v = sub(v, step);
  }
  return norm(sub(fly(p0, v, T), p1)) < 0.05 ? v : null;
}

export interface Speed { /** off the hand, m/s */ v: number; lo: number; hi: number; /** average over the flight, m/s */ avg: number; dist: number; T: number; h0: number }
/** A serve's or swing's speed: contact at time t0 at pixel px0 above foot0, played by the other side at t1 at px1
 * above foot1. `frame` is the read's time step (seconds), for the range. */
export function shotSpeed(cam: Camera, t0: number, px0: [number, number], foot0: [number, number], t1: number, px1: [number, number], foot1: [number, number], frame = 1 / 30, flight: { t: number; px: [number, number] }[] = []): Speed & { fit: boolean } | null {
  const ends = endsSpeed(cam, t0, px0, foot0, t1, px1, foot1, frame); if (!ends) return null;
  const S = flight.filter((x) => x.t > t0 + 1e-6 && x.t < t1 - 1e-6);
  if (S.length >= 4) {
    const p0 = ballAbove(cam, px0, foot0), p1 = ballAbove(cam, px1, foot1), v0 = launch(p0, p1, t1 - t0);
    const ctx = { foot0, foot1, t1, win: frame };
    const F = v0 && fitShot(cam, t0, S, p0, v0, ctx);
    if (F && F.rms < 12 && Number.isFinite(F.sd)) {
      // the range: the fit's own scatter, widened by what moving either end half a body-width
      // does (where a player stood is only roughly where the ball met them)
      // the touch fell somewhere in the frame before the first one showing it: half a frame back on average (the
      // ball was a touch faster then); anywhere from none to a whole frame goes in the range
      const back = (dt: number) => { const sp = norm(F.v); return norm([F.v[0] + K_DRAG * sp * F.v[0] * dt, F.v[1] + K_DRAG * sp * F.v[1] * dt, F.v[2] + (BALL.g + K_DRAG * sp * F.v[2]) * dt]); };
      const v = back(frame / 2), vs = [v - 2 * F.sd, v + 2 * F.sd, v * 0.985, v * 1.015, back(0), back(frame)]; // [0], [1] replaced by the jackknife below
      for (const [dx, dy] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as [number, number][]) {
        for (const c of [{ ...ctx, foot0: [foot0[0] + dx, foot0[1] + dy] as [number, number] }, { ...ctx, foot1: [foot1[0] + dx, foot1[1] + dy] as [number, number] }]) {
          const G = fitShot(cam, t0, S, F.p0, F.v, c), g = G && norm(G.v);
          if (G && g && G.rms < Math.max(12, F.rms * 1.5) && Math.abs(g - norm(F.v)) < 0.25 * norm(F.v)) vs.push(g); // a refit that wandered off isn't a range
        }
      }
      // how much the answer leans on any one sighting (a jackknife: refit leaving each out), two standard errors of that
      const jk: number[] = [];
      if (S.length <= 40) for (let i = 0; i < S.length; i++) { const G = fitShot(cam, t0, S.filter((_, j) => j !== i), F.p0, F.v, ctx); if (G) jk.push(norm(G.v)); }
      const n = jk.length, mean = jk.reduce((a, b) => a + b, 0) / Math.max(1, n), sdJ = n > 3 ? Math.sqrt(((n - 1) / n) * jk.reduce((a, b) => a + (b - mean) ** 2, 0)) : NaN;
      const spread = Number.isFinite(sdJ) ? [v - 2 * sdJ, v + 2 * sdJ] : [v - 2 * F.sd, v + 2 * F.sd];
      const all = [...vs.slice(2), ...spread];
      return { v, lo: Math.min(...all), hi: Math.max(...all), avg: ends.avg, dist: ends.dist, T: ends.T, h0: F.p0[2], fit: true };
    }
  }
  return { ...ends, fit: false };
}
function endsSpeed(cam: Camera, t0: number, px0: [number, number], foot0: [number, number], t1: number, px1: [number, number], foot1: [number, number], frame = 1 / 30): Speed | null {
  const one = (dt0: number, dt1: number, j0: [number, number], j1: [number, number]) => {
    const p0 = ballAbove(cam, px0, [foot0[0] + j0[0], foot0[1] + j0[1]]), p1 = ballAbove(cam, px1, [foot1[0] + j1[0], foot1[1] + j1[1]]);
    const T = t1 + dt1 - (t0 + dt0), v = launch(p0, p1, T);
    return v ? { v: norm(v), p0, p1, T } : null;
  };
  const mid = one(0, 0, [0, 0], [0, 0]); if (!mid) return null;
  const vs: number[] = [mid.v];
  const J = 0.3; // half a body-width
  for (const [a, b] of [[-frame / 2, frame / 2], [frame / 2, -frame / 2]] as const) for (const j of [[J, 0], [-J, 0], [0, J], [0, -J]] as [number, number][]) { const x = one(a, b, j, [-j[0], -j[1]]); if (x) vs.push(x.v); }
  vs.sort((a, b) => a - b);
  const dist = norm(sub(mid.p1, mid.p0));
  return { v: mid.v, lo: vs[Math.floor(vs.length * 0.1)], hi: vs[Math.ceil(vs.length * 0.9) - 1], avg: dist / mid.T, dist, T: mid.T, h0: mid.p0[2] };
}
/** The precise way, when the ball was seen in flight: the launch (where and how fast) that best explains every
 * sighting between the two touches, pixel by pixel (least squares through the camera, drag included). The range is
 * two standard errors of the fitted speed, from how well the sightings fit. Null with fewer than four sightings. */
export function fitShot(cam: Camera, t0: number, samples: { t: number; px: [number, number] }[], p0: V3, v0: V3, near?: { foot0: [number, number]; foot1: [number, number]; t1: number; win: number }): { v: V3; p0: V3; sd: number; rms: number; n: number } | null {
  const S = samples.filter((x) => x.t > t0 + 1e-6).sort((a, b) => a.t - b.t);
  if (S.length < 4) return null;
  const at = (q: number[]) => { // pixels predicted for params q = [x, y, z, vx, vy, vz]
    let p = [q[0], q[1], q[2]] as V3, v = [q[3], q[4], q[5]] as V3, t = t0; const out: [number, number][] = [];
    for (const smp of S) { const T = smp.t - t; const st = stepTo(p, v, T); p = st.p; v = st.v; t = smp.t; out.push(toPixel(cam, p)); }
    return out;
  };
  const resid = (q: number[]) => { const P = at(q), r: number[] = []; S.forEach((smp, i) => { r.push(P[i][0] - smp.px[0], P[i][1] - smp.px[1]); }); return r; };
  let q = [...p0, ...v0];
  // what's known about the ends, as it really is: the ball met the hitter within about half a metre of where she
  // stood (in any direction across the floor, plus how far it flies in a frame), and passed within half a metre of the player who played it next,
  // below head height, within a frame of when that touch was seen. Pixels alone can't tell a faster ball from a
  // nearer one along the camera's line of sight; these settle it without pretending to know more.
  // (the ball also travels up to a frame's worth past the hitter before the first frame that shows the touch)
  const W = cam.f / 40, R0 = 0.5 + norm(v0) * (near?.win ?? 0), hinge = (d: number) => Math.max(0, d - R0) * W;
  const full = (x: number[]) => {
    const out = resid(x);
    if (near) {
      out.push(hinge(Math.hypot(x[0] - near.foot0[0], x[1] - near.foot0[1])));
      let st = stepTo([x[0], x[1], x[2]], [x[3], x[4], x[5]], Math.max(0.02, near.t1 - t0 - near.win)), bd = Infinity, bz = 1;
      for (let k = 0; k <= 16; k++) { const d = Math.hypot(st.p[0] - near.foot1[0], st.p[1] - near.foot1[1]); if (d < bd) { bd = d; bz = st.p[2]; } st = stepTo(st.p, st.v, (2 * near.win) / 16); }
      out.push(hinge(bd), Math.max(0, bz - 2.2) * W, Math.max(0, 0.05 - bz) * W);
    }
    return out;
  };
  let r = full(q), cost = r.reduce((s, x) => s + x * x, 0), lam = 1e-2;
  for (let it = 0; it < 60; it++) {
    const J = q.map((_, k) => { const qk = q.slice(); const e = k < 3 ? 1e-3 : 1e-2; qk[k] += e; return full(qk).map((x, i) => (x - r[i]) / e); });
    const JTJ = q.map((_, a) => q.map((__, b) => J[a].reduce((s, x, i) => s + x * J[b][i], 0))), JTr = q.map((_, a) => J[a].reduce((s, x, i) => s + x * r[i], 0));
    let improved = false;
    for (let tries = 0; tries < 8 && !improved; tries++) {
      const A = JTJ.map((row, i) => row.map((x, j) => (i === j ? x * (1 + lam) + 1e-9 : x))), step = solveN(A, JTr);
      if (!step) { lam *= 10; continue; }
      const qn = q.map((x, i) => x - step[i]), rn = full(qn), cn = rn.reduce((s, x) => s + x * x, 0);
      if (cn < cost) { q = qn; r = rn; improved = true; const tiny = cost - cn < 1e-9 * (1 + cost); cost = cn; lam = Math.max(1e-7, lam / 5); if (tiny) it = 99; } else lam *= 10;
    }
    if (!improved) break;
  }
  const n = S.length * 2, rr = resid(q), rms = Math.sqrt(rr.reduce((s, x) => s + x * x, 0) / n);
  // standard error of the speed: from (JᵀJ)⁻¹ scaled by the residual variance, along the speed's direction
  const J = q.map((_, k) => { const qk = q.slice(); const e = k < 3 ? 1e-3 : 1e-2; qk[k] += e; return full(qk).map((x, i) => (x - full(q)[i]) / e); });
  const JTJ = q.map((_, a) => q.map((__, b) => J[a].reduce((s, x, i) => s + x * J[b][i], 0)));
  const vv = [q[3], q[4], q[5]] as V3, sp = norm(vv), g = [0, 0, 0, vv[0] / sp, vv[1] / sp, vv[2] / sp];
  const Cg = solveN(JTJ, g), varSp = Cg ? Math.max(0, g.reduce((s, x, i) => s + x * Cg[i], 0)) * Math.max(1, rms) ** 2 * (n / Math.max(1, n - 6)) : NaN;
  return { v: vv, p0: [q[0], q[1], q[2]], sd: Math.sqrt(varSp), rms, n: S.length };
}
function stepTo(p: V3, v: V3, T: number, dt = 0.002): { p: V3; v: V3 } {
  for (let t = 0; t < T - 1e-9; t += dt) {
    const h = Math.min(dt, T - t), s = norm(v), a: V3 = [-K_DRAG * s * v[0], -K_DRAG * s * v[1], -BALL.g - K_DRAG * s * v[2]];
    const vm: V3 = add(v, scale(a, h / 2)), sm = norm(vm), am: V3 = [-K_DRAG * sm * vm[0], -K_DRAG * sm * vm[1], -BALL.g - K_DRAG * sm * vm[2]];
    p = add(p, scale(vm, h)); v = add(v, scale(am, h));
  }
  return { p, v };
}
function solveN(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null; [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

export const mph = (mps: number) => mps * 2.23694, kmh = (mps: number) => mps * 3.6;

/* ---------- small vector helpers ---------- */
function norm(a: V3) { return Math.hypot(a[0], a[1], a[2]); }
function norm1(a: V3): V3 { const n = norm(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; }
function scale(a: V3, s: number): V3 { return [a[0] * s, a[1] * s, a[2] * s]; }
function add(a: V3, b: V3): V3 { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function sub(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a: V3, b: V3): V3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function mul(M: number[][], v: V3): V3 { return [M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2], M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2], M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]]; }
function mulT(M: number[][], v: V3): V3 { return [M[0][0] * v[0] + M[1][0] * v[1] + M[2][0] * v[2], M[0][1] * v[0] + M[1][1] * v[1] + M[2][1] * v[2], M[0][2] * v[0] + M[1][2] * v[1] + M[2][2] * v[2]]; }
function solve3(A: number[][], b: V3): V3 | null {
  const det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(A); if (Math.abs(D) < 1e-12) return null;
  const r: number[] = [];
  for (let k = 0; k < 3; k++) { const M = A.map((row, i) => row.map((x, j) => (j === k ? b[i] : x))); r.push(det(M) / D); }
  return r as V3;
}
export type { Hmg };

/** Speeds for a rally's serves and swings: each to the next touch on the other side (not a block: the ball is still
 * on its way there). Keyed by the touch's index. Only where both players were seen standing on the court. */
export function rallySpeeds(r: { touches: { t: number; x: number; y: number; half: "near" | "far" | null; skill?: string; at?: [number, number] }[]; path?: { t: number; x: number; y: number }[] }, cam: Camera, frame: number): Map<number, Speed & { fit: boolean }> {
  const out = new Map<number, Speed & { fit: boolean }>(), T = r.touches;
  T.forEach((a, i) => {
    if (!a.at || !a.half || (a.skill !== "serve" && a.skill !== "attack" && a.skill !== "over")) return;
    let b: (typeof T)[number] | undefined;
    for (let j = i + 1; j < T.length; j++) { if (T[j].half && T[j].half !== a.half && T[j].skill !== "block") { b = T[j]; break; } if (T[j].half === a.half && T[j].skill !== "block") break; }
    if (!b?.at || b.t - a.t > 2.5) return;
    const flight = (r.path || []).filter((p) => p.t > a.t && p.t < b!.t).map((p) => ({ t: p.t, px: [p.x, p.y] as [number, number] }));
    const sp = shotSpeed(cam, a.t, [a.x, a.y], a.at, b.t, [b.x, b.y], b.at, frame, flight);
    // a speed no volleyball reaches (or one too unsure to mean anything) isn't shown
    if (sp && sp.v > 3 && sp.v < 40 && (sp.hi - sp.lo) / sp.v < 0.5) out.set(i, sp);
  });
  return out;
}
