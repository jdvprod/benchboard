/** Reading a game film in the browser: step through each rally's frames, find the people and the ball with
 * MediaPipe's object detector (EfficientDet-Lite, Apache 2.0; already used by the motion lab), and hand the frames to
 * the pure pipeline. Nothing leaves the device. The ball is often a few pixels across in a wide shot, so besides the
 * whole frame the detector also looks, enlarged, around where the ball was (or, when it's lost, at the upper half in
 * two tiles, where serves and sets fly). Tests swap in a synthetic film through window.__FC_TEST_FILM. */
import { homography } from "../../motion/movement";
import { sceneDetector, seekVideo } from "../../motion/pose";
import type { Cand } from "./ballpath";
import type { Det } from "./tracker";
import { FrameSeen, playSpans, readRally } from "./pipeline";
import { RallyRead, winners } from "./rally";
import type { Track } from "./tracker";

const COURT: [number, number][] = [[0, 0], [9, 0], [9, 18], [0, 18]];
/** fps: how often the film was looked at (the time step for speeds); path: where the ball was actually seen. */
export interface FilmRead { rallies: (RallyRead & { tracks: Track[]; ballSeen: number; path?: { t: number; x: number; y: number }[] })[]; w: number; h: number; sec: number; fps?: number; corners?: [number, number][];
  /** what the detector saw, frame by frame, per window (kept for a check file; dropped past about 20 minutes of reading) */
  seen?: FrameSeen[][]; windows?: { start: number; end: number }[] }

/** Split one window's frames into rallies where the ball is gone for `gap` seconds (a whistle window holds one rally;
 * a long stretch of film holds several). */
export function splitByBall(frames: FrameSeen[], gap = 2.2): FrameSeen[][] {
  const out: FrameSeen[][] = []; let cur: FrameSeen[] = [], lastBall = -Infinity;
  for (const f of frames) {
    const seen = f.balls.some((b) => b.s >= 0.3);
    if (seen && f.t - lastBall > gap && cur.length) { if (cur.some((x) => x.balls.length)) out.push(cur); cur = []; }
    cur.push(f); if (seen) lastBall = f.t;
  }
  if (cur.some((x) => x.balls.length)) out.push(cur);
  // each rally ends a second after the ball was last seen
  return out.map((c) => { const last = [...c].reverse().find((x) => x.balls.some((b) => b.s >= 0.3))?.t ?? c[c.length - 1].t; return c.filter((x) => x.t <= last + 1); }).filter((c) => c.length >= 8);
}

export async function readFilm(v: HTMLVideoElement, corners: [number, number][], windows: { start: number; end: number }[], opt: { fps?: number; scout?: boolean; hits?: readonly number[]; onProgress?: (f: number, msg: string) => void; stop?: () => boolean } = {}): Promise<FilmRead> {
  const t0 = performance.now(), fps = opt.fps ?? 20;
  let test: undefined | ((t: number) => FrameSeen | null);
  if ((window as any).__FC_TEST_FILM) {
    // tests: a synthetic film (a side-out rally, then an ace), seen exactly as the detector would report it
    const S = await import("./synth");
    const a = S.synthRally(S.SIDEOUT, [5, 14], { t0: 1 }).frames, b = S.synthRally([S.SIDEOUT[0], { who: 7, at: [4.5, 15], h: 0.7, skill: "receive", dt: 1.3 }], [8.5, 17.5], { t0: 14, seed: 11 }).frames;
    const all = a.concat(b);
    test = (t) => { const f = all.reduce((p, q) => (Math.abs(q.t - t) < Math.abs(p.t - t) ? q : p)); return Math.abs(f.t - t) < 0.04 ? f : { t, people: all[0].people, balls: [] }; };
    corners = S.IMG_CORNERS;
  }
  const h = homography(corners, COURT);
  if (!h) throw new Error("Those four corners don't make a court. Tap them again, in order.");
  const det = test ? null : await sceneDetector();
  const W = test ? 1920 : v.videoWidth || 1920, H = test ? 1080 : v.videoHeight || 1080; // the synthetic film is 1080p
  // work on a copy no wider than 1280 (enough for people; the ball gets its own enlarged look)
  const k = Math.min(1, 1280 / W), cw = Math.round(W * k), ch = Math.round(H * k);
  const full = document.createElement("canvas"); full.width = cw; full.height = ch; const fx = full.getContext("2d", { willReadFrequently: true })!;
  const crop = document.createElement("canvas"); crop.width = crop.height = 448; const cx = crop.getContext("2d")!;
  /** One frame: people and ball candidates, with an enlarged look where the ball was (or the upper half when lost). */
  const see = async (t: number, lastBall: Cand | null): Promise<FrameSeen | null> => {
    if (test) return test(t);
    await seekVideo(v, t);
    fx.drawImage(v, 0, 0, cw, ch);
    const ds = det!.detect(full);
    const people: Det[] = ds.filter((d) => d.kind === "person").map((d) => ({ box: [d.box[0] / k, d.box[1] / k, d.box[2] / k, d.box[3] / k], score: d.score }));
    const balls: Cand[] = ds.filter((d) => d.kind === "ball").map((d) => ({ x: (d.box[0] + d.box[2] / 2) / k, y: (d.box[1] + d.box[3] / 2) / k, r: (d.box[2] + d.box[3]) / 4 / k, s: d.score }));
    const looks: [number, number, number][] = lastBall ? [[lastBall.x, lastBall.y, Math.max(160, lastBall.r * 24)]] : [[W * 0.3, H * 0.35, H * 0.55], [W * 0.7, H * 0.35, H * 0.55]];
    for (const [lx, ly, size] of looks) {
      const sx = Math.max(0, Math.min(W - size, lx - size / 2)), sy = Math.max(0, Math.min(H - size, ly - size / 2));
      cx.clearRect(0, 0, 448, 448); cx.drawImage(v, sx, sy, size, size, 0, 0, 448, 448);
      for (const d of det!.detect(crop)) if (d.kind === "ball") balls.push({ x: sx + ((d.box[0] + d.box[2] / 2) * size) / 448, y: sy + ((d.box[1] + d.box[3] / 2) * size) / 448, r: ((d.box[2] + d.box[3]) / 4) * size / 448, s: d.score });
    }
    return { t, people, balls };
  };
  // A film with no whistle to go by: a quick look every half second finds where the ball is in play, and only
  // those stretches are read closely (dead time is most of a match, so this is several times faster).
  let scoutShare = 0;
  if (opt.scout) {
    const seen: number[] = [], span = windows.reduce((s, w) => s + Math.max(0, w.end - w.start), 0) || 1; let looked = 0;
    for (const w of windows) for (let t = w.start; t <= w.end; t += 0.5) {
      if (opt.stop?.()) break;
      const f = await see(t, null); looked += 0.5;
      if (f && f.balls.some((b) => b.s >= 0.3)) seen.push(t);
      if (Math.round(looked * 2) % 20 === 0) { opt.onProgress?.(0.3 * Math.min(1, looked / span), "finding where the ball is in play"); await new Promise((r) => setTimeout(r, 0)); }
    }
    windows = playSpans(seen);
    scoutShare = 0.3;
  }
  const total = windows.reduce((s, w) => s + Math.max(0, w.end - w.start), 0) || 1;
  let done = 0;
  const out: FilmRead["rallies"] = [], kept: FrameSeen[][] = [], keepAll = total <= 20 * 60;
  for (const w of windows) {
    if (opt.stop?.()) break;
    const frames: FrameSeen[] = []; let lastBall: Cand | null = null, lastSeen = -9;
    for (let t = w.start; t <= w.end; t += 1 / fps) {
      if (opt.stop?.()) break;
      const f = await see(t, lastBall);
      if (!f) continue;
      // where to look closely next frame: the best ball this frame, or the last one for half a second
      const b = f.balls.filter((x) => x.s >= 0.3).sort((p, q) => q.s - p.s)[0];
      if (b) { lastBall = b; lastSeen = f.t; } else if (f.t - lastSeen > 0.5) lastBall = null;
      frames.push(f);
      done += 1 / fps;
      if (frames.length % 4 === 0) { opt.onProgress?.(scoutShare + (1 - scoutShare) * Math.min(1, done / total), `rally ${out.length + 1}`); await new Promise((r) => setTimeout(r, 0)); }
    }
    for (const part of splitByBall(frames)) out.push(readRally(part, h, { hits: opt.hits }));
    if (keepAll) kept.push(frames);
  }
  winners(out);
  return { rallies: out, w: W, h: H, sec: Math.round((performance.now() - t0) / 100) / 10, fps, corners, ...(keepAll ? { seen: kept, windows } : {}) };
}

/** Read again from what the detector saw (a check file), with today's code: no video, no detector. */
export function rereadFilm(seen: FrameSeen[][], corners: [number, number][], hits?: readonly number[]): FilmRead["rallies"] {
  const h = homography(corners, COURT); if (!h) throw new Error("bad corners");
  const out: FilmRead["rallies"] = [];
  for (const frames of seen) for (const part of splitByBall(frames)) out.push(readRally(part, h, { hits }));
  winners(out); return out;
}
