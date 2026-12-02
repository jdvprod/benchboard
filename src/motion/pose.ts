/** Finds the body in each frame of a video, on the device: Google's MediaPipe pose model (33 points per person),
 * loaded the first time the motion lab is used (about 9 MB, then cached by the browser). The video never leaves
 * the phone or laptop; only the numbers are saved. Tests swap in a synthetic athlete through window.__FC_TEST_POSE. */
import type { Pt } from "./mechanics";

const VER = "0.10.14";
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";

/** Something that can give the poses at a time: a real video with the model, or the test athlete. */
export interface PoseSource { duration: number; w: number; h: number; at(t: number): Promise<(Pt | null)[][]>; close?(): void }

const models = new Map<number, Promise<any>>();
let lastTs = 0;

async function landmarker(numPoses: number): Promise<any> {
  if (!models.has(numPoses)) models.set(numPoses, (async () => {
    const url = CDN + "/vision_bundle.mjs"; // loaded from the CDN at runtime, not bundled
    const vision: any = await import(/* @vite-ignore */ url);
    const files = await vision.FilesetResolver.forVisionTasks(`${CDN}/wasm`);
    const make = (delegate: "GPU" | "CPU") => vision.PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numPoses, minPoseDetectionConfidence: 0.4, minTrackingConfidence: 0.4 });
    try { return await make("GPU"); } catch { return await make("CPU"); }
  })().catch((e) => { models.delete(numPoses); throw e; }));
  return models.get(numPoses)!;
}

const seek = (v: HTMLVideoElement, t: number) => new Promise<void>((res) => {
  if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2) return res();
  const on = () => { v.removeEventListener("seeked", on); res(); };
  v.addEventListener("seeked", on); v.currentTime = t;
});

/** A video element (already loaded) read through the model. */
export async function videoSource(v: HTMLVideoElement, numPoses = 1): Promise<PoseSource> {
  const test = (window as any).__FC_TEST_POSE;
  if (test) return testSource(test, numPoses);
  const lm = await landmarker(numPoses);
  return {
    duration: v.duration, w: v.videoWidth, h: v.videoHeight,
    async at(t) {
      await seek(v, t);
      lastTs = Math.max(lastTs + 1, Math.round(t * 1000));
      const r = lm.detectForVideo(v, lastTs);
      return (r?.landmarks || []).map((ps: any[]) => ps.map((p) => [p.x * v.videoWidth, p.y * v.videoHeight, p.visibility ?? 1] as Pt));
    },
  };
}

/** The synthetic athlete, for tests and for trying the lab without a video. */
export async function testSource(kind: string, numPoses = 1): Promise<PoseSource> {
  const { synthAttack, synthPass } = await import("./synth");
  // the sample rep is a typical young hitter: no arm swing back, a low elbow on the draw, no wrist snap
  const fr = kind === "pass" ? synthPass({ fps: 30 }) : kind === "model" ? synthAttack({ fps: 30, flight: 0.6 }) : synthAttack({ fps: 30, flight: 0.6, flaw: ["no-arms-back", "low-elbow", "no-snap"] });
  const shift = (k: (Pt | null)[], dx: number) => k.map((p) => (p ? [p[0] + dx, p[1], p[2]] as Pt : null));
  return {
    duration: fr[fr.length - 1].t, w: 3200, h: 1100,
    async at(t) { let i = 0; while (i + 1 < fr.length && fr[i + 1].t <= t + 1e-6) i++; const k = fr[i].k; return numPoses > 1 ? [k, shift(fr[0].k, 1600)] : [k]; },
  };
}

/** Reads the poses every 1/fps seconds between start and end. */
export async function readPoses(src: PoseSource, opt: { fps: number; start?: number; end?: number; onProgress?: (f: number) => void; stop?: () => boolean }): Promise<{ t: number; poses: (Pt | null)[][] }[]> {
  const a = Math.max(0, opt.start || 0), b = Math.min(src.duration, opt.end ?? src.duration), out: { t: number; poses: (Pt | null)[][] }[] = [];
  const n = Math.max(1, Math.floor((b - a) * opt.fps));
  for (let i = 0; i <= n; i++) {
    if (opt.stop?.()) break;
    const t = a + i / opt.fps;
    out.push({ t, poses: await src.at(Math.min(t, Math.max(0, src.duration - 0.001))) });
    if (i % 3 === 0) { opt.onProgress?.(i / n); await new Promise((r) => setTimeout(r, 0)); }
  }
  opt.onProgress?.(1);
  return out;
}
