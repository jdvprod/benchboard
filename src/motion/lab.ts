/** Lab-grade tracking: RTMPose (OpenMMLab), the open model the research-grade markerless pipelines (Sports2D,
 * Pose2Sim, rtmlib) use, run in the browser through ONNX Runtime Web. MediaPipe finds the player and gives a box;
 * RTMPose then reads her joints inside that box, frame by frame.
 *
 * Model: RTMPose-m, Body7, Halpe26 keypoints (the 17 COCO points plus head top, neck, pelvis and three points per
 * foot: big toe, small toe, heel), 256×192 input, SimCC output (an x and a y classification per keypoint at twice the
 * input resolution). About 56 MB, downloaded once and kept in the browser's cache. */
import type { Pt } from "./mechanics";

export const LAB_MODEL = "https://huggingface.co/pocketpose/onnx-models/resolve/main/pose_estimation-halpe26/halpe26_td-cc_rtmpose-m_body7_256x192.onnx";
export const LAB_MB = 56;
const ORT_VER = "1.20.1", ORT = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
export const IN_W = 192, IN_H = 256;
const MEAN = [123.675, 116.28, 103.53], STD = [58.395, 57.12, 57.375];

/** The box RTMPose looks in: around the visible joints, padded 25% (as RTMPose was trained), stretched to the model's
 * 3:4 shape. [center x, center y, width, height] in video pixels. */
export function boxFor(k: (Pt | null)[]): [number, number, number, number] | null {
  const vis = k.filter((p): p is Pt => !!p && (p[2] ?? 1) >= 0.2);
  if (vis.length < 6) return null;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of vis) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  // the nose is the top joint; the top of the head (and a raised hand's fingertips) sit a little above it
  const hgt = y1 - y0; y0 -= hgt * 0.08;
  let w = (x1 - x0) * 1.25, h = (y1 - y0) * 1.25;
  if (w / h > IN_W / IN_H) h = (w * IN_H) / IN_W; else w = (h * IN_W) / IN_H;
  return [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(w, 8), Math.max(h, 8)];
}

/** Halpe26 → the 33-point layout the rest of the lab uses (MediaPipe's): face, arms, hips, legs, heels and toes. */
export const HALPE_TO_MP: [number, number][] = [
  [0, 0], [2, 1], [5, 2], [7, 3], [8, 4], [11, 5], [12, 6], [13, 7], [14, 8], [15, 9], [16, 10],
  [23, 11], [24, 12], [25, 13], [26, 14], [27, 15], [28, 16], [29, 24], [30, 25], [31, 20], [32, 21],
];

/** SimCC decoding: the peak of each keypoint's x and y distributions, at `ratio` bins per input pixel; the score is
 * the lower of the two peaks. Returns points in model-input pixels. */
export function decodeSimcc(sx: Float32Array, sy: Float32Array, K: number, ratio = 2): [number, number, number][] {
  const lx = sx.length / K, ly = sy.length / K, out: [number, number, number][] = [];
  for (let k = 0; k < K; k++) {
    let bx = 0, vx = -Infinity, by = 0, vy = -Infinity;
    for (let i = 0; i < lx; i++) { const v = sx[k * lx + i]; if (v > vx) { vx = v; bx = i; } }
    for (let i = 0; i < ly; i++) { const v = sy[k * ly + i]; if (v > vy) { vy = v; by = i; } }
    out.push([bx / ratio, by / ratio, Math.min(vx, vy)]);
  }
  return out;
}

/** Model-input pixels → video pixels, for a box [cx, cy, w, h]. */
export const fromInput = (p: [number, number, number], box: [number, number, number, number]): Pt => [box[0] - box[2] / 2 + (p[0] * box[2]) / IN_W, box[1] - box[3] / 2 + (p[1] * box[3]) / IN_H, p[2]];

/** Puts RTMPose's points into the lab's layout, keeping MediaPipe's where RTMPose isn't sure. The index fingertips
 * (which Halpe26 lacks) are carried out past the wrist along the forearm, a hand's length. */
export function merge(prev: (Pt | null)[], rtm: Pt[], thr = 0.3): (Pt | null)[] {
  const k = prev.slice(); while (k.length < 33) k.push(null);
  for (const [mp, h] of HALPE_TO_MP) { const p = rtm[h], c = p?.[2] ?? 0; if (p && c >= thr) k[mp] = [p[0], p[1], Math.min(1, c)]; }
  // fingertips: RTMPose has none, so carry MediaPipe's along with the refined wrist; only guess from the forearm when there was none
  for (const [f, w, e] of [[19, 15, 13], [20, 16, 14]]) {
    const W = k[w], E = k[e], P = prev[f], PW = prev[w];
    if (P && PW && W && (P[2] ?? 1) >= thr) k[f] = [P[0] + W[0] - PW[0], P[1] + W[1] - PW[1], Math.min(P[2] ?? 1, W[2] ?? 1)];
    else if (W && E && (W[2] ?? 1) >= thr && (E[2] ?? 1) >= thr) k[f] = [W[0] + (W[0] - E[0]) * 0.32, W[1] + (W[1] - E[1]) * 0.32, Math.min(W[2] ?? 1, E[2] ?? 1)];
  }
  return k;
}

/** RGBA pixels of the 192×256 crop → the model's input: [1, 3, 256, 192], normalized, in RGB or BGR order. */
export function toTensorData(rgba: Uint8ClampedArray, bgr = false): Float32Array {
  const n = IN_W * IN_H, out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const src = rgba[i * 4 + (bgr ? 2 - c : c)]; out[c * n + i] = (src - MEAN[c]) / STD[c]; }
  return out;
}

let session: Promise<{ run: (x: Float32Array) => Promise<{ sx: Float32Array; sy: Float32Array; K: number }> }> | null = null;

/** Loads ONNX Runtime Web and the model (from the cache after the first time), on the GPU where the browser allows. */
export function loadLab(onProgress?: (f: number) => void): Promise<{ run: (x: Float32Array) => Promise<{ sx: Float32Array; sy: Float32Array; K: number }> }> {
  if (!session) session = (async () => {
    let ort: any;
    try { ort = await import(/* @vite-ignore */ ORT + "ort.webgpu.min.mjs"); } catch { ort = await import(/* @vite-ignore */ ORT + "ort.min.mjs"); }
    ort.env.wasm.wasmPaths = ORT;
    if (!(self as any).crossOriginIsolated) ort.env.wasm.numThreads = 1;
    // the model, from the cache if we have it
    let buf: ArrayBuffer | null = null;
    const cache = "caches" in self ? await caches.open("fc-models").catch(() => null) : null;
    const hit = await cache?.match(LAB_MODEL);
    if (hit) buf = await hit.arrayBuffer();
    else {
      const r = await fetch(LAB_MODEL); if (!r.ok || !r.body) throw new Error(`model download failed (${r.status})`);
      const total = +(r.headers.get("content-length") || LAB_MB * 1e6), reader = r.body.getReader(), parts: Uint8Array[] = []; let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(Math.min(0.99, got / total)); }
      const all = new Uint8Array(got); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
      buf = all.buffer; cache?.put(LAB_MODEL, new Response(all.slice(0), { headers: { "content-type": "application/octet-stream" } })).catch(() => {});
    }
    let s: any;
    try { s = await ort.InferenceSession.create(buf, { executionProviders: ["webgpu", "wasm"], graphOptimizationLevel: "all" }); }
    catch { s = await ort.InferenceSession.create(buf, { executionProviders: ["wasm"] }); }
    const input = s.inputNames[0];
    onProgress?.(1);
    return {
      async run(x: Float32Array) {
        const res = await s.run({ [input]: new ort.Tensor("float32", x, [1, 3, IN_H, IN_W]) });
        const outs = s.outputNames.map((nm: string) => res[nm]);
        // simcc_x is [1, K, 2·192], simcc_y is [1, K, 2·256]: tell them apart by length
        const a = outs[0], b = outs[1], K = a.dims[1];
        const [ox, oy] = a.dims[2] <= b.dims[2] ? [a, b] : [b, a];
        return { sx: ox.data as Float32Array, sy: oy.data as Float32Array, K };
      },
    };
  })().catch((e) => { session = null; throw e; });
  return session;
}

/** Re-reads every frame with RTMPose inside the box MediaPipe found. `grab` draws the box from the video frame at time
 * t into a 192×256 canvas and returns its pixels. On the first good frame both color orders are tried and the one the
 * model is more confident with is kept (exports differ). Frames without a box keep MediaPipe's points. */
export type LabNet = { run: (x: Float32Array) => Promise<{ sx: Float32Array; sy: Float32Array; K: number }> };
export async function refineLab<F extends { t: number; k: (Pt | null)[]; w?: unknown }>(frames: F[], grab: (t: number, box: [number, number, number, number]) => Promise<Uint8ClampedArray>, opt: { net?: LabNet; onLoad?: (f: number) => void; onProgress?: (f: number) => void; stop?: () => boolean } = {}): Promise<{ frames: F[]; score: number }> {
  const net = opt.net ?? (await loadLab(opt.onLoad));
  let bgr: boolean | null = null, sum = 0, cnt = 0;
  const out: F[] = [];
  const read = async (px: Uint8ClampedArray, box: [number, number, number, number], order: boolean) => { const r = await net.run(toTensorData(px, order)); return decodeSimcc(r.sx, r.sy, r.K).map((p) => fromInput(p, box)); };
  for (let i = 0; i < frames.length; i++) {
    if (opt.stop?.()) { out.push(...frames.slice(i)); break; }
    const f = frames[i], box = boxFor(f.k);
    if (!box) { out.push(f); continue; }
    const px = await grab(f.t, box);
    let pts: Pt[];
    if (bgr == null) {
      const a = await read(px, box, false), b = await read(px, box, true);
      const m = (q: Pt[]) => q.slice(0, 17).reduce((s, p) => s + (p[2] ?? 0), 0) / 17;
      bgr = m(b) > m(a); pts = bgr ? b : a;
    } else pts = await read(px, box, bgr);
    const body = pts.slice(0, 17); sum += body.reduce((s, p) => s + (p[2] ?? 0), 0) / body.length; cnt++;
    // RTMPose sharpens the 2D points; MediaPipe's 3D estimate is kept for joint angles, since a flat picture angle is worse off-axis
    out.push({ ...f, k: merge(f.k, pts) });
    if (i % 2 === 0) { opt.onProgress?.(i / frames.length); await new Promise((r) => setTimeout(r, 0)); }
  }
  opt.onProgress?.(1);
  return { frames: out, score: cnt ? sum / cnt : 0 };
}

/** For tests and the demo: a stand-in for the model that "sees" known joints. `truth(t)` gives the true points (the
 * lab's 33-point layout) for the frame last grabbed; it answers with SimCC peaks exactly there, so the whole path
 * (box, crop, decode, back to video pixels, merge) is exercised without the 56 MB download. */
export function fakeNet(truth: () => { k: (Pt | null)[]; box: [number, number, number, number] } | null, conf = 0.9): LabNet {
  return {
    async run() {
      const K = 26, sx = new Float32Array(K * IN_W * 2), sy = new Float32Array(K * IN_H * 2), tr = truth();
      if (tr) for (const [mp, h] of HALPE_TO_MP) {
        const p = tr.k[mp]; if (!p) continue;
        const ix = ((p[0] - (tr.box[0] - tr.box[2] / 2)) * IN_W) / tr.box[2], iy = ((p[1] - (tr.box[1] - tr.box[3] / 2)) * IN_H) / tr.box[3];
        const bx = Math.round(ix * 2), by = Math.round(iy * 2);
        if (bx >= 0 && bx < IN_W * 2) sx[h * IN_W * 2 + bx] = conf;
        if (by >= 0 && by < IN_H * 2) sy[h * IN_H * 2 + by] = conf;
      }
      return { sx, sy, K };
    },
  };
}
