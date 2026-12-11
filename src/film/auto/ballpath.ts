/** The ball's path through a rally from per-frame detections. A detector finds "sports ball" candidates in each
 * frame (often several: the real ball, a ball in a cart, a round light); this keeps the one that moves like a ball.
 * Ideas from the TrackNet line of work (Huang et al. 2019; Chen & Wang 2023, MIT): use motion across frames, drop
 * things that never move, and fill short gaps along the flight curve. Pure. */

export interface Cand { x: number; y: number; r: number; s: number }
export interface BallPt { t: number; x: number; y: number; r: number; filled?: boolean }

/** Candidates that sit in the same spot for much of the clip (balls in a cart, lights) aren't the ball in play. */
export function dropStatic(frames: { t: number; c: Cand[] }[], tol = 4, share = 0.35): { t: number; c: Cand[] }[] {
  const cells = new Map<string, number>();
  const key = (c: Cand) => `${Math.round(c.x / tol)}:${Math.round(c.y / tol)}`;
  for (const f of frames) for (const k of new Set(f.c.map(key))) cells.set(k, (cells.get(k) || 0) + 1);
  // out of the frames where anything round was seen at all (a stretch of empty frames mustn't hide a fixture)
  const n = Math.max(1, frames.filter((f) => f.c.length).length);
  return frames.map((f) => ({ t: f.t, c: f.c.filter((c) => { const k = cells.get(key(c)) || 0; return k < 8 || k / n < share; }) }));
}

/** Link candidates into one path. `maxSpeed` is pixels per second the ball can plausibly move in this video. */
export function linkBall(frames: { t: number; c: Cand[] }[], opt: { maxSpeed?: number; minScore?: number; gap?: number } = {}): (BallPt | null)[] {
  const fs = dropStatic(frames);
  const maxSpeed = opt.maxSpeed ?? 2500, minScore = opt.minScore ?? 0.25, gap = opt.gap ?? 0.35;
  const out: (BallPt | null)[] = fs.map(() => null);
  let last: BallPt | null = null, prev: BallPt | null = null;
  for (let i = 0; i < fs.length; i++) {
    const f = fs[i];
    if (!f.c.length) continue;
    if (last && f.t - last.t > gap) { last = null; prev = null; } // lost it: start over
    let pick: Cand | null = null;
    if (last) {
      // where it should be now: keep going the way it was going (gravity is small over a frame or two)
      const dt = f.t - last.t, vx = prev ? (last.x - prev.x) / Math.max(1e-3, last.t - prev.t) : 0, vy = prev ? (last.y - prev.y) / Math.max(1e-3, last.t - prev.t) : 0;
      const px = last.x + vx * dt, py = last.y + vy * dt, gate = maxSpeed * dt + 3 * last.r;
      let bd = Infinity;
      for (const c of f.c) { const d = Math.hypot(c.x - px, c.y - py) - c.s * last.r; if (Math.hypot(c.x - last.x, c.y - last.y) <= gate && d < bd) { bd = d; pick = c; } }
    }
    if (!pick) { const best = f.c.reduce((a, b) => (b.s > a.s ? b : a)); if (best.s >= minScore) { pick = best; if (last) prev = null; } }
    if (!pick) continue;
    const p: BallPt = { t: f.t, x: pick.x, y: pick.y, r: pick.r };
    out[i] = p; prev = last; last = p;
  }
  // a single point with nothing around it is usually a false find
  for (let i = 0; i < out.length; i++) if (out[i] && !(out[i - 1] || out[i - 2]) && !(out[i + 1] || out[i + 2])) out[i] = null;
  return fillGaps(fs.map((f) => f.t), out, gap);
}

/** Fill short gaps along a curve through the points either side (a ball in flight is close to a parabola). */
export function fillGaps(ts: number[], pts: (BallPt | null)[], gap = 0.35): (BallPt | null)[] {
  const out = pts.slice();
  for (let i = 0; i < out.length; i++) {
    if (out[i]) continue;
    let a = i - 1; while (a >= 0 && !out[a]) a--;
    let b = i; while (b < out.length && !out[b]) b++;
    if (a < 0 || b >= out.length || ts[b] - ts[a] > gap) { i = b; continue; }
    // up to two known points each side, for a quadratic in time
    const ks = [a - 1, a, b, b + 1].filter((k) => k >= 0 && k < out.length && out[k]).map((k) => out[k]!);
    for (let j = a + 1; j < b; j++) out[j] = { ...fitAt(ks, ts[j]), t: ts[j], r: (out[a]!.r + out[b]!.r) / 2, filled: true };
    i = b;
  }
  return out;
}
function fitAt(ps: BallPt[], t: number): { x: number; y: number } {
  if (ps.length < 3) { const [p, q] = [ps[0], ps[ps.length - 1]], u = (t - p.t) / Math.max(1e-6, q.t - p.t); return { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u }; }
  const t0 = ps[0].t;
  const solve = (val: (p: BallPt) => number) => { // least squares c0 + c1 τ + c2 τ²
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
    for (const p of ps) { const x = p.t - t0, y = val(p); s0++; s1 += x; s2 += x * x; s3 += x ** 3; s4 += x ** 4; y0 += y; y1 += x * y; y2 += x * x * y; }
    const m = [[s0, s1, s2, y0], [s1, s2, s3, y1], [s2, s3, s4, y2]];
    for (let c = 0; c < 3; c++) { let r = c; for (let k = c + 1; k < 3; k++) if (Math.abs(m[k][c]) > Math.abs(m[r][c])) r = k; [m[c], m[r]] = [m[r], m[c]]; const d = m[c][c] || 1e-9; for (let k = 0; k < 3; k++) if (k !== c) { const f = m[k][c] / d; for (let j = c; j < 4; j++) m[k][j] -= f * m[c][j]; } }
    const co = [m[0][3] / (m[0][0] || 1e-9), m[1][3] / (m[1][1] || 1e-9), m[2][3] / (m[2][2] || 1e-9)], x = t - t0;
    return co[0] + co[1] * x + co[2] * x * x;
  };
  return { x: solve((p) => p.x), y: solve((p) => p.y) };
}
