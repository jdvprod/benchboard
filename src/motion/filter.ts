/** Cleaning raw pose tracks the way biomechanics labs do (the same steps as open-source tools like Sports2D and
 * Pose2Sim) before anything is measured:
 *  1. Left/right swaps: from the side, pose models sometimes trade the left and right arm or leg for a frame. Each
 *     limb is put back on whichever side keeps it moving smoothly.
 *  2. Glitches: a point that jumps away for a frame and comes straight back is thrown out.
 *  3. Gaps: short holes are bridged with a smooth curve, not a straight line.
 *  4. A zero-lag 2nd-order Butterworth low-pass (run forward and backward, Winter's correction), the standard
 *     filter for movement data: about 7 Hz for the trunk and legs and 12 Hz for the arms and hands, so jitter goes
 *     but the whip of a fast arm survives.
 * Pure and unit tested. Points are [x, y, visibility] in pixels. */
import type { PoseFrame, Pt } from "./mechanics";

const ok = (p: Pt | null | undefined): p is Pt => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && (p[2] == null || p[2] >= 0.3);

/** Zero-lag Butterworth low-pass of one signal sampled at fs Hz, cut off at fc Hz. */
export function butterworth(xs: number[], fs: number, fc: number): number[] {
  const n = xs.length; if (n < 7) return xs.slice();
  const f = Math.min(fc, fs * 0.4), C = 0.802; // Winter's correction: two passes would otherwise cut lower than asked
  const wc = Math.tan((Math.PI * f) / fs) / C, k1 = Math.SQRT2 * wc, k2 = wc * wc, a0 = k2 / (1 + k1 + k2), a1 = 2 * a0, a2 = a0, k3 = (2 * a0) / k2, b1 = -2 * a0 + k3, b2 = 1 - 2 * a0 - k3;
  const pad = Math.min(n - 1, 12), ext: number[] = [];
  for (let i = pad; i > 0; i--) ext.push(2 * xs[0] - xs[i]);   // reflect the ends so the filter doesn't ring at them
  ext.push(...xs);
  for (let i = 1; i <= pad; i++) ext.push(2 * xs[n - 1] - xs[n - 1 - i]);
  const pass = (v: number[]) => { const y = v.slice(); for (let i = 2; i < v.length; i++) y[i] = a0 * v[i] + a1 * v[i - 1] + a2 * v[i - 2] + b1 * y[i - 1] + b2 * y[i - 2]; return y; };
  const fwd = pass(ext), back = pass(fwd.slice().reverse()).reverse();
  return back.slice(pad, pad + n);
}

/** Landmark chains that can swap sides: [left ids, right ids]. */
const ARMS: [number[], number[]] = [[13, 15, 17, 19, 21], [14, 16, 18, 20, 22]];
const LEGS: [number[], number[]] = [[25, 27, 29, 31], [26, 28, 30, 32]];
const ARM_IDS = new Set([13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);

/** Puts swapped arms and legs back on their own side, frame by frame. */
export function fixSwaps(frames: PoseFrame[]): PoseFrame[] {
  const out = frames.map((f) => ({ ...f, k: f.k.slice() }));
  for (const [L, R] of [ARMS, LEGS]) {
    for (let i = 1; i < out.length; i++) {
      const a = out[i - 1].k, b = out[i].k;
      let keep = 0, swap = 0, c = 0;
      L.forEach((l, j) => { const r = R[j]; if (ok(a[l]) && ok(a[r]) && ok(b[l]) && ok(b[r])) { keep += Math.hypot(b[l][0] - a[l][0], b[l][1] - a[l][1]) + Math.hypot(b[r][0] - a[r][0], b[r][1] - a[r][1]); swap += Math.hypot(b[r][0] - a[l][0], b[r][1] - a[l][1]) + Math.hypot(b[l][0] - a[r][0], b[l][1] - a[r][1]); c++; } });
      if (c && swap < keep * 0.55) L.forEach((l, j) => { const r = R[j], t = b[l]; b[l] = b[r]; b[r] = t; });
    }
  }
  return out;
}

/** Throws out one-frame jumps: a point far from where its neighbors agree it should be. `body` is body height in px. */
export function dropGlitches(frames: PoseFrame[], body: number): PoseFrame[] {
  const out = frames.map((f) => ({ ...f, k: f.k.slice() }));
  for (let j = 0; j < 33; j++) for (let i = 1; i < out.length - 1; i++) {
    const a = frames[i - 1].k[j], b = frames[i].k[j], c = frames[i + 1].k[j];
    if (!ok(a) || !ok(b) || !ok(c)) continue;
    const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2, off = Math.hypot(b[0] - mx, b[1] - my), span = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (off > 0.12 * body && off > 1.5 * span) out[i].k[j] = null;
  }
  return out;
}

/** Bridges holes of up to maxGap frames on a smooth curve through the points either side. */
export function fillGaps(frames: PoseFrame[], maxGap = 8): PoseFrame[] {
  const out = frames.map((f) => ({ ...f, k: f.k.slice() })), n = out.length;
  for (let j = 0; j < 33; j++) {
    let last = -1;
    for (let i = 0; i < n; i++) {
      if (!ok(out[i].k[j])) continue;
      if (last >= 0 && i - last > 1 && i - last <= maxGap + 1) {
        const p1 = out[last].k[j]!, p2 = out[i].k[j]!, p0 = last > 0 && ok(out[last - 1].k[j]) ? out[last - 1].k[j]! : p1, p3 = i < n - 1 && ok(out[i + 1].k[j]) ? out[i + 1].k[j]! : p2;
        for (let m = last + 1; m < i; m++) {
          const u = (m - last) / (i - last), u2 = u * u, u3 = u2 * u;
          const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (-a + 3 * b - 3 * c + d) * u3);
          out[m].k[j] = [cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1]), 0.5];
        }
      }
      last = i;
    }
  }
  return out;
}

/** Smooths every landmark with the Butterworth filter, over each unbroken run of frames. */
export function smooth(frames: PoseFrame[], fcBody = 7, fcArm = 12): PoseFrame[] {
  const n = frames.length; if (n < 7) return frames;
  const fs = (n - 1) / Math.max(1e-6, frames[n - 1].t - frames[0].t);
  const out = frames.map((f) => ({ ...f, k: f.k.slice() }));
  for (let j = 0; j < 33; j++) {
    const fc = ARM_IDS.has(j) ? fcArm : fcBody;
    for (let i = 0; i < n; ) {
      if (!ok(frames[i].k[j])) { i++; continue; }
      let e = i; while (e + 1 < n && ok(frames[e + 1].k[j])) e++;
      if (e - i >= 6) {
        const xs = [], ys = []; for (let m = i; m <= e; m++) { xs.push(frames[m].k[j]![0]); ys.push(frames[m].k[j]![1]); }
        const fx = butterworth(xs, fs, fc), fy = butterworth(ys, fs, fc);
        for (let m = i; m <= e; m++) out[m].k[j] = [fx[m - i], fy[m - i], frames[m].k[j]![2]];
      }
      i = e + 1;
    }
  }
  // the 3D world points get the same filter (they're in meters, around the hips)
  if (frames.some((f) => f.w)) for (let j = 0; j < 33; j++) {
    const fc = ARM_IDS.has(j) ? fcArm : fcBody;
    for (let i = 0; i < n; ) {
      if (!frames[i].w?.[j]) { i++; continue; }
      let e = i; while (e + 1 < n && frames[e + 1].w?.[j]) e++;
      if (e - i >= 6) for (let c = 0; c < 3; c++) {
        const v = butterworth(Array.from({ length: e - i + 1 }, (_, m) => frames[i + m].w![j]![c]), fs, fc);
        for (let m = i; m <= e; m++) { const w = (out[m].w = out[m].w === frames[m].w ? frames[m].w!.slice() : out[m].w!); w[j] = (w[j] ? [...w[j]!] : [0, 0, 0]) as [number, number, number]; w[j]![c] = v[m - i]; }
      }
      i = e + 1;
    }
  }
  return out;
}

/** The whole clean-up, in order. */
export function refine(frames: PoseFrame[], body: number): PoseFrame[] {
  return smooth(fillGaps(dropGlitches(fixSwaps(frames), body)));
}
