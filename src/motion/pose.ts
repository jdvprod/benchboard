/** Finds the body in each frame of a video, on the device: Google's MediaPipe pose model (BlazePose GHUM, 33 points
 * per person, in the picture and in 3D meters), loaded the first time the motion lab is used and then cached by the
 * browser. The video never leaves the phone or laptop; only the numbers are saved.
 *
 * Built for accuracy the way lab pipelines are:
 *  - every frame the camera actually recorded is read (the clip's own frame rate, up to 240 for slow motion);
 *  - "most accurate" uses the heavy model;
 *  - once she's found, each frame is cropped around her and enlarged before the model sees it (the model only looks
 *    at 256×256 pixels, so a player who is small in a wide gym shot loses her hands and feet without this);
 *  - the model's 3D world points come along, so joint angles don't depend on where the camera stood.
 * Tests swap in a synthetic athlete through window.__FC_TEST_POSE. */
import type { Pt } from "./mechanics";

const VER = "0.10.14";
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODELS = {
  full: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
  heavy: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task",
};
export type Quality = keyof typeof MODELS;
export type W3 = [number, number, number];

/** One frame's people: image points per person, and 3D world points per person when the model gives them. */
export interface PoseHit { poses: (Pt | null)[][]; worlds?: (W3 | null)[][] }
export type Roi = [number, number, number, number];
/** Something that can give the poses at a time: a real video with the model, or the test athlete.
 *  `roi` asks for one person inside a box (x, y, w, h in video pixels), enlarged first. */
export interface PoseSource { duration: number; w: number; h: number; fps?: number; at(t: number, roi?: Roi): Promise<PoseHit>; /** balls found inside a box: [x, y, radius, confidence] in video pixels */ ball?(t: number, roi: Roi): Promise<[number, number, number, number][]>; /** the picture inside a box [cx, cy, w, h], drawn to 192×256 RGBA, for lab-grade tracking */ grab?(t: number, box: [number, number, number, number]): Promise<Uint8ClampedArray>; /** tests and the demo: the true joints of the frame last grabbed */ truth?(): { k: (Pt | null)[]; box: [number, number, number, number] } | null; close?(): void }

const models = new Map<string, Promise<any>>();
let lastTs = 0;

async function landmarker(numPoses: number, q: Quality, tag = ""): Promise<any> {
  const key = `${numPoses}:${q}:${tag}`;
  if (!models.has(key)) models.set(key, (async () => {
    const url = CDN + "/vision_bundle.mjs"; // loaded from the CDN at runtime, not bundled
    const vision: any = await import(/* @vite-ignore */ url);
    const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const make = (delegate: "GPU" | "CPU") => vision.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODELS[q], delegate }, runningMode: "VIDEO", numPoses, minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4 });
    try { return await make("GPU"); } catch { return await make("CPU"); }
  })().catch((e) => { models.delete(key); throw e; }));
  return models.get(key)!;
}

/** The ball finder: MediaPipe's object detector (EfficientDet-Lite, trained on COCO, which has a "sports ball"
 * class), run on a crop around where the ball should be, enlarged, since a ball is only a few pixels across in a
 * wide shot. Loaded only when ball tracking is on. */
const DETECTORS = ["efficientdet_lite2/float16/1/efficientdet_lite2.tflite", "efficientdet_lite2/float32/1/efficientdet_lite2.tflite", "efficientdet_lite0/float16/1/efficientdet_lite0.tflite", "efficientdet_lite0/int8/1/efficientdet_lite0.tflite"].map((f) => "https://storage.googleapis.com/mediapipe-models/object_detector/" + f);
let detector: Promise<any> | null = null;
function ballDetector(): Promise<any> {
  if (!detector) detector = (async () => {
    const vision: any = await import(/* @vite-ignore */ CDN + "/vision_bundle.mjs");
    const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const make = (model: string, delegate: "GPU" | "CPU") => vision.ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: "IMAGE", scoreThreshold: 0.15, maxResults: 6, categoryAllowlist: ["sports ball"] });
    // the most accurate model this device can load (448-pixel EfficientDet-Lite2), falling back to the smaller one
    let last: unknown;
    for (const model of DETECTORS) for (const d of ["GPU", "CPU"] as const) { try { return await make(model, d); } catch (e) { last = e; } }
    throw last;
  })().catch((e) => { detector = null; throw e; });
  return detector;
}

/** People and balls in one pass (film reading): the same EfficientDet-Lite, allowed both classes, more results. */
let peopleDet: Promise<any> | null = null;
export function sceneDetector(): Promise<{ detect: (img: CanvasImageSource) => { kind: "person" | "ball"; box: [number, number, number, number]; score: number }[] }> {
  if (!peopleDet) peopleDet = (async () => {
    const vision: any = await import(/* @vite-ignore */ CDN + "/vision_bundle.mjs");
    const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const make = (model: string, delegate: "GPU" | "CPU") => vision.ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetPath: model, delegate }, runningMode: "IMAGE", scoreThreshold: 0.12, maxResults: 25, categoryAllowlist: ["person", "sports ball"] });
    let last: unknown, det: any = null;
    for (const model of DETECTORS) { for (const d of ["GPU", "CPU"] as const) { try { det = await make(model, d); break; } catch (e) { last = e; } } if (det) break; }
    if (!det) throw last;
    return { detect: (img: CanvasImageSource) => (det.detect(img)?.detections || []).map((d: any) => ({ kind: d.categories?.[0]?.categoryName === "person" ? "person" : "ball", box: [d.boundingBox.originX, d.boundingBox.originY, d.boundingBox.width, d.boundingBox.height], score: d.categories?.[0]?.score ?? 0 })) };
  })().catch((e) => { peopleDet = null; throw e; });
  return peopleDet;
}

export const seekVideo = (v: HTMLVideoElement, t: number) => seek(v, t);
const seek = (v: HTMLVideoElement, t: number) => new Promise<void>((res) => {
  if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2) return res();
  const on = () => { v.removeEventListener("seeked", on); res(); };
  v.addEventListener("seeked", on); v.currentTime = t;
});

/** The clip's own frame rate, from the gaps between frames as it plays a moment (muted). */
export async function videoFps(v: HTMLVideoElement): Promise<number> {
  const rvfc = (v as any).requestVideoFrameCallback?.bind(v);
  if (!rvfc) return 30;
  const times: number[] = [], start = v.currentTime, wasMuted = v.muted;
  v.muted = true;
  await new Promise<void>((done) => {
    const step = (_: number, meta: any) => { times.push(meta.mediaTime); if (times.length < 14 && !v.ended) rvfc(step); else done(); };
    rvfc(step); v.play().catch(() => done()); setTimeout(done, 1500);
  });
  v.pause(); v.muted = wasMuted; await seek(v, start);
  return snapFps(times);
}
/** Frame rate from frame times, snapped to the usual camera rates. */
export function snapFps(times: number[]): number {
  const gaps = times.slice(1).map((t, i) => t - times[i]).filter((d) => d > 0.002).sort((a, b) => a - b);
  if (!gaps.length) return 30;
  const fps = 1 / gaps[Math.floor(gaps.length / 2)];
  return [24, 25, 30, 48, 50, 60, 120, 240].reduce((b, r) => (Math.abs(r - fps) < Math.abs(b - fps) ? r : b), 30);
}

/** The box to crop around a person: her points' bounds, padded, made square, kept inside the picture. */
export function roiFor(k: (Pt | null)[], w: number, h: number, pad = 1.7): Roi | null {
  const pts = k.filter((p): p is Pt => !!p && (p[2] ?? 1) >= 0.3);
  if (pts.length < 6) return null;
  const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), y1 = Math.max(...pts.map((p) => p[1]));
  const size = Math.min(w, h, Math.max(Math.max(x1 - x0, y1 - y0) * pad, Math.min(w, h) * 0.2));
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return [Math.max(0, Math.min(w - size, cx - size / 2)), Math.max(0, Math.min(h - size, cy - size / 2)), size, size];
}
/** A point found in the enlarged crop (0–1 across it), back in the full picture. */
export const fromRoi = (r: Roi, nx: number, ny: number): [number, number] => [r[0] + nx * r[2], r[1] + ny * r[3]];

/** A video element (already loaded) read through the model. */
export async function videoSource(v: HTMLVideoElement, numPoses = 1, q: Quality = "full"): Promise<PoseSource> {
  const test = (window as any).__FC_TEST_POSE;
  if (test) return testSource(test, numPoses);
  const [lm, one] = await Promise.all([landmarker(numPoses, q), landmarker(1, q, "roi")]);
  const fps = await videoFps(v).catch(() => 30);
  const crop = document.createElement("canvas"); crop.width = crop.height = 512;
  const cx = crop.getContext("2d")!;
  const worldsOf = (r: any): (W3 | null)[][] | undefined => r?.worldLandmarks?.map((ps: any[]) => ps.map((p) => [p.x, p.y, p.z] as W3));
  const lcrop = document.createElement("canvas"); lcrop.width = 192; lcrop.height = 256;
  const lx = lcrop.getContext("2d", { willReadFrequently: true })!;
  const bcrop = document.createElement("canvas"); bcrop.width = bcrop.height = 448;
  const bx = bcrop.getContext("2d")!;
  return {
    duration: v.duration, w: v.videoWidth, h: v.videoHeight, fps,
    async grab(t, box) {
      await seek(v, t);
      // the box, scaled to the model's 192×256; anything outside the picture is black, so the geometry stays exact
      const sx = 192 / box[2], sy = 256 / box[3];
      lx.setTransform(1, 0, 0, 1, 0, 0); lx.fillStyle = "#000"; lx.fillRect(0, 0, 192, 256);
      lx.setTransform(sx, 0, 0, sy, -(box[0] - box[2] / 2) * sx, -(box[1] - box[3] / 2) * sy);
      lx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight);
      lx.setTransform(1, 0, 0, 1, 0, 0);
      return lx.getImageData(0, 0, 192, 256).data;
    },
    async ball(t, roi) {
      const det = await ballDetector();
      await seek(v, t);
      bx.clearRect(0, 0, 448, 448); bx.drawImage(v, roi[0], roi[1], roi[2], roi[3], 0, 0, 448, 448);
      const r = det.detect(bcrop), k = roi[2] / 448;
      return (r?.detections || []).map((d: any) => { const bb = d.boundingBox; return [roi[0] + (bb.originX + bb.width / 2) * k, roi[1] + (bb.originY + bb.height / 2) * k, ((bb.width + bb.height) / 4) * k, d.categories?.[0]?.score ?? 0] as [number, number, number, number]; });
    },
    async at(t, roi) {
      await seek(v, t);
      lastTs = Math.max(lastTs + 1, Math.round(t * 1000));
      if (roi) {
        cx.clearRect(0, 0, 512, 512); cx.drawImage(v, roi[0], roi[1], roi[2], roi[3], 0, 0, 512, 512);
        const r = one.detectForVideo(crop, lastTs);
        return { poses: (r?.landmarks || []).map((ps: any[]) => ps.map((p) => { const [x, y] = fromRoi(roi, p.x, p.y); return [x, y, p.visibility ?? 1] as Pt; })), worlds: worldsOf(r) };
      }
      const r = lm.detectForVideo(v, lastTs);
      return { poses: (r?.landmarks || []).map((ps: any[]) => ps.map((p) => [p.x * v.videoWidth, p.y * v.videoHeight, p.visibility ?? 1] as Pt)), worlds: worldsOf(r) };
    },
  };
}

/** The synthetic athlete, for tests and for trying the lab without a video. */
export async function testSource(kind: string, numPoses = 1): Promise<PoseSource> {
  const { synthLine, synthAttack, synthPass, synthFrontLanding, synthJumps, synthServe, synthBall, synthBlock, synthSet, SERVE_CONTACT, PASS_CONTACT, SET_CONTACT } = await import("./synth");
  // the sample rep is a typical young hitter: no arm swing back, a low elbow on the draw, no wrist snap
  const fr = kind === "set" ? synthSet({ fps: 60, back: true, leanBack: true }) : kind === "block" ? synthBlock({ footwork: "cross", swing: true, drift: true, fps: 60 }) : kind === "serve" ? synthServe({ fps: 60 }) : kind === "hopL" || kind === "hopR" ? synthJumps({ kind: "cmj", fps: 60, oneLeg: kind === "hopL" ? "l" : "r", flight: kind === "hopL" ? 0.36 : 0.42 }) : kind === "tuck" ? synthJumps({ kind: "tuck", fps: 60, n: 10, valgus: true, lowTuck: true }) : kind === "drop" ? synthJumps({ kind: "drop", fps: 60, contact: 0.24 }) : kind === "front" ? synthFrontLanding({ fps: 30, valgus: true }) : kind === "pass" ? synthPass({ fps: 30, swing: true }) : kind === "line" ? synthLine({ fps: 30 }) : kind === "model" ? synthAttack({ fps: 30, flight: 0.6 }) : synthAttack({ fps: 30, flight: 0.6, flaw: ["no-arms-back", "low-elbow", "no-snap"] });
  // side-view hits and serves get headroom above, so the ball at the top of the reach stays in the picture
  const top = ["attack", "model", "line", "serve", "pass", "set"].includes(kind) ? 160 : 0;
  if (top) for (const f of fr) f.k = f.k.map((p) => (p ? [p[0], p[1] + top, p[2]] as Pt : null));
  let balls: ([number, number, number] | null)[] | undefined, last: { k: (Pt | null)[]; box: [number, number, number, number] } | null = null;
  const shift = (k: (Pt | null)[], dx: number) => k.map((p) => (p ? [p[0] + dx, p[1], p[2]] as Pt : null));
  return {
    duration: fr[fr.length - 1].t, w: kind === "block" ? 2400 : ["front", "tuck", "drop", "hopL", "hopR"].includes(kind) ? 1600 : 3200, h: 1100 + top, fps: ["tuck", "drop", "hopL", "hopR", "serve", "block", "set"].includes(kind) ? 60 : 30,
    async ball(t, roi) {
      balls ??= kind === "set" ? synthBall(fr, { kind: "set", contactT: SET_CONTACT, angle: 112, speed: 7, w: 3200, h: 1100 + top }) : kind === "pass" ? synthBall(fr, { kind: "pass", contactT: PASS_CONTACT, angle: 75, speed: 9, w: 3200, h: 1100 + top }) : kind === "serve" ? synthBall(fr, { kind: "serve", contactT: SERVE_CONTACT, w: 3200, h: 1100 + top }) : kind === "attack" || kind === "model" ? synthBall(fr, { kind: "spike", w: 3200, h: 1100 + top }) : kind === "line" ? fr.map(() => null) : fr.map(() => null);
      let i = 0; while (i + 1 < fr.length && fr[i + 1].t <= t + 1e-6) i++;
      const b = balls[i];
      return b && b[0] >= roi[0] && b[0] <= roi[0] + roi[2] && b[1] >= roi[1] && b[1] <= roi[1] + roi[3] ? [[b[0], b[1], b[2], 0.8]] : [];
    },
    async grab(t, box) { let i = 0; while (i + 1 < fr.length && fr[i + 1].t <= t + 1e-6) i++; last = { k: fr[i].k, box }; return new Uint8ClampedArray(192 * 256 * 4); },
    truth: () => last,
    async at(t, roi) {
      let i = 0; while (i + 1 < fr.length && fr[i + 1].t <= t + 1e-6) i++;
      const k = fr[i].k;
      return { poses: roi || numPoses <= 1 ? [k] : [k, shift(fr[0].k, 1600)] };
    },
  };
}

export interface ReadFrame { t: number; poses: (Pt | null)[][]; worlds?: (W3 | null)[][] }
const visible = (p: Pt | null | undefined): p is Pt => !!p && (p[2] ?? 1) >= 0.3;
const feetMid = (k: (Pt | null)[]): [number, number] | null => { const a = k[27], b = k[28]; return visible(a) && visible(b) ? [(a[0] + b[0]) / 2, Math.max(a[1], b[1])] : visible(a) ? [a[0], a[1]] : visible(b) ? [b[0], b[1]] : null; };

/** Reads the poses every 1/fps seconds between start and end. With `focus` (a tapped spot and the time it was tapped)
 * it finds that player, then crops around her every frame (forward from the tap, then back to the start) and returns
 * only her. */
export async function readPoses(src: PoseSource, opt: { fps: number; start?: number; end?: number; focus?: [number, number, number]; onProgress?: (f: number) => void; stop?: () => boolean }): Promise<ReadFrame[]> {
  const a = Math.max(0, opt.start || 0), b = Math.min(src.duration, opt.end ?? src.duration);
  const n = Math.max(1, Math.floor((b - a) * opt.fps)), times = Array.from({ length: n + 1 }, (_, i) => Math.min(a + i / opt.fps, Math.max(0, src.duration - 0.001)));
  const out: ReadFrame[] = new Array(times.length);
  let done = 0;
  const tick = async () => { done++; if (done % 3 === 0) { opt.onProgress?.(done / times.length); await new Promise((r) => setTimeout(r, 0)); } };
  if (!opt.focus) {
    for (let i = 0; i < times.length; i++) { if (opt.stop?.()) break; const h = await src.at(times[i]); out[i] = { t: times[i], ...h }; await tick(); }
    opt.onProgress?.(1); return out.filter(Boolean);
  }
  const near = (h: PoseHit, p: [number, number]) => { let bi = -1, bd = Infinity; h.poses.forEach((k, j) => { const f = feetMid(k); if (f) { const d = Math.hypot(f[0] - p[0], f[1] - p[1]); if (d < bd) { bd = d; bi = j; } } }); return bi; };
  let i0 = 0; while (i0 + 1 < times.length && times[i0 + 1] <= opt.focus[2]) i0++;
  for (const dir of [1, -1]) {
    let last: [number, number] = [opt.focus[0], opt.focus[1]], roi: Roi | null = null;
    for (let i = dir === 1 ? i0 : i0 - 1; dir === 1 ? i < times.length : i >= 0; i += dir) {
      if (opt.stop?.()) break;
      let hit: PoseHit | null = null, j = -1;
      if (roi) { hit = await src.at(times[i], roi); j = hit.poses.length ? near(hit, last) : -1; }
      if (j < 0) { hit = await src.at(times[i]); j = near(hit, last); } // lost her (or the first frame): look at the whole picture
      const k = j >= 0 ? hit!.poses[j] : null, f = k ? feetMid(k) : null;
      if (k && f && Math.hypot(f[0] - last[0], f[1] - last[1]) < Math.max(src.w, src.h) * 0.25) {
        last = f; roi = roiFor(k, src.w, src.h);
        out[i] = { t: times[i], poses: [k], worlds: hit!.worlds?.[j] ? [hit!.worlds[j]] : undefined };
      } else { roi = null; out[i] = { t: times[i], poses: [] }; }
      await tick();
    }
  }
  opt.onProgress?.(1);
  return out.filter(Boolean);
}
