/** Motion lab: volleyball mechanics from a phone video, the way pitching apps break down a delivery. A pose model
 * (see pose.ts) gives 33 body points per frame; this file turns those into phases (approach, plant, takeoff, peak,
 * contact, landing) and coach-readable numbers with a target and a cue for each. Pure and unit tested.
 *
 * What's solid from one phone camera: jump height from flight time (h = g·t²/8, no scale needed), timing, and joint
 * angles in the camera's plane. Speeds and reach need a scale, taken from the player's height (default 1.70 m), so
 * they're estimates and labeled that way. Points use MediaPipe's landmark numbering, in pixels, y pointing down. */

import { refine } from "./filter";
export type Pt = [number, number, number?]; // x, y (pixels), visibility 0…1
/** One frame: image points, and the model's 3D world points in meters when it gives them. */
export interface PoseFrame { t: number; k: (Pt | null)[]; w?: ([number, number, number] | null)[] }
export type Skill = "attack" | "serve" | "block" | "set" | "pass" | "jump";
export type View = "side" | "front";
export type Status = "good" | "ok" | "work" | "info";

export const SKILLS: [Skill, string][] = [["attack", "Attack"], ["serve", "Serve"], ["block", "Block"], ["set", "Set"], ["pass", "Pass"], ["jump", "Jump test"]];

export interface Metric { id: string; label: string; value: number | null; text: string; target: string; status: Status; cue: string; /** Approach, Arm swing, Contact, Landing */ group?: string }
export interface Phase { id: string; label: string; i: number; t: number }
/** An angle to draw on the frame: the joint (three landmarks, angle at the middle one) at a phase. */
export interface Mark { phase: string; i: number; pts: [number, number, number]; deg: number }
export interface Analysis {
  ok: boolean; reason?: string; skill: Skill; view: View; marks?: Mark[];
  /** travel direction (+1 right, -1 left), body height in pixels, and the arm swing style seen (attacks) */
  dir?: number; bodyPx?: number; viewAuto?: boolean; style?: { name: string; note: string };
  /** where the floor is (pixels) and, frame by frame: knee and hitting-elbow angles (°), hip and hand heights (m) */
  /** share of frames (from the plant to the landing, or the whole rep) where every joint that matters was clearly seen */
  quality?: number;
  /** which tracker read the body: MediaPipe alone, or RTMPose on top (lab grade), with RTMPose's mean confidence */
  tracker?: { name: string; conf?: number; note?: string };
  ground?: number; /** the net height used (blocking) */ net?: number; series?: { t: number[]; knee: (number | null)[]; elbow: (number | null)[]; hip: (number | null)[]; hand: (number | null)[]; com?: (number | null)[] };
  /** the body's center of mass in image pixels, frame by frame (de Leva's segment model) */
  com?: (Pt | null)[];
  /** the kinematic sequence: how fast each link turned through the swing (0–1 of its own peak), and when it peaked */
  seq?: { t: number[]; links: { name: string; v: number[]; peak: number }[] };
  /** the ball, when it was followed: where it was each frame, the contact frame, speed (m/s), launch angle and toss (m) */
  ball?: { track: ({ x: number; y: number; r: number; filled?: boolean } | null)[]; contact: number | null; speed: number | null; angle: number | null; toss: number | null };
  /** approach footwork: each touchdown (image x, the floor's y), and which one starts the long step */
  steps?: { t: number; x: number; y: number; sd: "l" | "r"; m?: number }[];
  /** jump tests: which test was read, and each jump in it */
  test?: { kind: "cmj" | "drop" | "tuck"; /** a single-leg jump: the leg she jumped and landed on */ leg?: "L" | "R"; jumps: { t0: number; t1: number; h: number; contact: number | null; flags: string[] }[] };
  phases: Phase[]; metrics: Metric[]; score: number | null;
  hand: "L" | "R"; jump: number | null; flight: number | null; scale: number; cues: string[];
}

/** MediaPipe pose landmark numbers. */
export const L = { nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lIx: 19, rIx: 20, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32 };
/** Bones to draw, as landmark pairs. */
export const BONES: [number, number][] = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32]];
export const G = 9.81;

/** Body segments for the center of mass: de Leva (1996), adjusting Zatsiorsky–Seluyanov's gamma-scan data, female
 * values. Each is [mass share, proximal point, distal point, center of mass as a share of the way from proximal]. */
export const SEGMENTS: { name: string; m: number; a: number | "midSh" | "midHip"; b: number | "midSh" | "midHip"; c: number }[] = [
  { name: "head", m: 0.0668, a: 0, b: "midSh", c: 0.3 },
  { name: "trunk", m: 0.4257, a: "midSh", b: "midHip", c: 0.4964 },
  { name: "upper arm L", m: 0.0255, a: 11, b: 13, c: 0.5754 }, { name: "upper arm R", m: 0.0255, a: 12, b: 14, c: 0.5754 },
  { name: "forearm L", m: 0.0138, a: 13, b: 15, c: 0.4559 }, { name: "forearm R", m: 0.0138, a: 14, b: 16, c: 0.4559 },
  { name: "hand L", m: 0.0056, a: 15, b: 19, c: 0.4 }, { name: "hand R", m: 0.0056, a: 16, b: 20, c: 0.4 },
  { name: "thigh L", m: 0.1478, a: 23, b: 25, c: 0.3612 }, { name: "thigh R", m: 0.1478, a: 24, b: 26, c: 0.3612 },
  { name: "shank L", m: 0.0481, a: 25, b: 27, c: 0.4416 }, { name: "shank R", m: 0.0481, a: 26, b: 28, c: 0.4416 },
  { name: "foot L", m: 0.0129, a: 29, b: 31, c: 0.4014 }, { name: "foot R", m: 0.0129, a: 30, b: 32, c: 0.4014 },
];
/** Whole-body center of mass from one frame's points, or null if too much of the body is missing. A missing hand or
 * foot is left out (they weigh little); a missing big segment means no answer. */
export function centerOfMass(k: (Pt | null)[]): Pt | null {
  const pt = (j: number | "midSh" | "midHip"): Pt | null => j === "midSh" ? mid(k[11], k[12]) : j === "midHip" ? mid(k[23], k[24]) : ok(k[j]) ? k[j] : null;
  let sx = 0, sy = 0, sm = 0, big = 0;
  for (const sg of SEGMENTS) {
    const a = pt(sg.a), b = pt(sg.b);
    if (!a || !b) { if (sg.m > 0.02) big += sg.m; continue; }
    sx += sg.m * (a[0] + (b[0] - a[0]) * sg.c); sy += sg.m * (a[1] + (b[1] - a[1]) * sg.c); sm += sg.m;
  }
  return sm > 0.85 && big < 0.06 ? [sx / sm, sy / sm, 1] : null;
}

const MIN_VIS = 0.3;
const ok = (p: Pt | null | undefined): p is Pt => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && (p[2] == null || p[2] >= MIN_VIS);
const mid = (a: Pt | null, b: Pt | null): Pt | null => (ok(a) && ok(b) ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 1] : ok(a) ? a : ok(b) ? b : null);
/** The angle at b, in degrees (180 = straight). */
export function angle(a: Pt | null, b: Pt | null, c: Pt | null): number | null {
  if (!ok(a) || !ok(b) || !ok(c)) return null;
  const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]], n = Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]);
  if (!n) return null;
  return (Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / n))) * 180) / Math.PI;
}
const pct = (xs: number[], q: number) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))] : NaN; };

/** Fills short gaps in each landmark by straight-line interpolation and smooths with a 3-frame average. */
export function clean(frames: PoseFrame[]): PoseFrame[] {
  const n = frames.length, out: PoseFrame[] = frames.map((f) => ({ t: f.t, k: f.k.slice() }));
  for (let j = 0; j < 33; j++) {
    let last = -1;
    for (let i = 0; i < n; i++) {
      if (!ok(out[i].k[j])) continue;
      if (last >= 0 && i - last > 1 && i - last <= 6) {
        const a = out[last].k[j]!, b = out[i].k[j]!;
        for (let m = last + 1; m < i; m++) { const f = (m - last) / (i - last); out[m].k[j] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 0.5]; }
      }
      last = i;
    }
    const raw = out.map((f) => f.k[j]);
    for (let i = 1; i < n - 1; i++) {
      const a = raw[i - 1], b = raw[i], c = raw[i + 1];
      if (ok(a) && ok(b) && ok(c)) out[i].k[j] = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, b[2]];
    }
  }
  return out;
}

/** Parses heights like 5'10", 5-10, 178cm or 1.78 into meters. */
export function heightMeters(s: string | null | undefined): number | null {
  if (!s) return null;
  const t = s.trim().toLowerCase();
  let m = t.match(/^(\d)\s*(?:'|ft|-|’)\s*(\d{1,2})?/); if (m) { const v = (+m[1] * 12 + (+m[2] || 0)) * 0.0254; return v > 1.2 && v < 2.3 ? v : null; }
  m = t.match(/^(\d{3})\s*cm/); if (m) return +m[1] / 100;
  m = t.match(/^([12]\.\d+)/); if (m) return +m[1];
  return null;
}

/** Parses a length like 7'6", 7-6, 229cm or 2.29 into meters, within a sane range (reaches, heights). */
export function lengthMeters(s: string | null | undefined, lo = 1.2, hi = 3.4): number | null {
  if (!s) return null;
  const t = s.trim().toLowerCase();
  let m = t.match(/^(\d{1,2})\s*(?:'|ft|-|’|′)\s*(\d{1,2}(?:\.\d)?)?/), v: number | null = null;
  if (m) v = (+m[1] * 12 + (+m[2] || 0)) * 0.0254;
  else if ((m = t.match(/^(\d{3})\s*cm/))) v = +m[1] / 100;
  else if ((m = t.match(/^(\d{2,3})\s*(?:in|"|″)/))) v = +m[1] * 0.0254;
  else if ((m = t.match(/^([123]\.\d+)/))) v = +m[1];
  return v != null && v >= lo && v <= hi ? v : null;
}

export const inches = (m: number) => Math.round(m * 39.37);
export const feetInches = (m: number) => { const i = inches(m); return `${Math.floor(i / 12)}′${i % 12}″`; };
const ftIn = (m: number) => { const i = inches(m); return `${Math.floor(i / 12)}′${i % 12}″`; };
const metric = (id: string, label: string, value: number | null, text: string, target: string, status: Status, cue: string): Metric => ({ id, label, value, text: value == null ? "—" : text, target, status: value == null ? "info" : status, cue });
/** good inside [g0,g1], ok inside [o0,o1], otherwise work. */
const band = (v: number | null, g0: number, g1: number, o0: number, o1: number): Status => (v == null ? "info" : v >= g0 && v <= g1 ? "good" : v >= o0 && v <= o1 ? "ok" : "work");

/** Levels a clip filmed with the camera rolled a little (a handheld phone, a crooked tripod): the floor is where her
 * feet come down, so a line through the lowest foot in each frame, fit to the frames where she's on the floor, gives
 * the floor's slope in the picture; everything is turned back by that much. Only when she travels far enough across
 * the frame to show the slope (a side-on approach), and only for a tilt between half a degree and 15 degrees. */
export function level(F: PoseFrame[], tall: number): PoseFrame[] {
  const FEET = [27, 28, 29, 30, 31, 32];
  const pts: [number, number][] = [];
  for (const f of F) { let lo: [number, number] | null = null; for (const j of FEET) { const p = f.k[j]; if (p && (p[2] ?? 1) >= 0.3 && (!lo || p[1] > lo[1])) lo = [p[0], p[1]]; } if (lo) pts.push(lo); }
  if (pts.length < 10) return F;
  const xs = pts.map((p) => p[0]), spanX = Math.max(...xs) - Math.min(...xs);
  if (spanX < 1.2 * tall) return F; // not enough travel across the frame to tell a tilt from a step up
  // fit, then keep the points on or below the line (feet down) and fit again
  let use = pts, a = 0, b = 0;
  for (let it = 0; it < 4; it++) {
    const n = use.length, mx = use.reduce((s, p) => s + p[0], 0) / n, my = use.reduce((s, p) => s + p[1], 0) / n;
    const sxx = use.reduce((s, p) => s + (p[0] - mx) ** 2, 0), sxy = use.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0);
    b = sxx > 0 ? sxy / sxx : 0; a = my - b * mx;
    const res = pts.map((p) => p[1] - (a + b * p[0])), cut = [...res].sort((u, v) => u - v)[Math.floor(res.length * 0.4)];
    use = pts.filter((_, i) => res[i] >= cut);
    if (use.length < 8) break;
  }
  const ang = Math.atan(b), deg = Math.abs(ang * 180 / Math.PI);
  if (deg < 0.5 || deg > 15) return F;
  const c = Math.cos(-ang), s = Math.sin(-ang), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = a + b * cx;
  return F.map((f) => ({ ...f, k: f.k.map((p) => (p ? [cx + (p[0] - cx) * c - (p[1] - cy) * s, cy + (p[0] - cx) * s + (p[1] - cy) * c, p[2]] as Pt : null)) }));
}

export function analyze(raw: PoseFrame[], skill: Skill, opt: { /** net height in meters (2.24 women and girls, 2.43 men) */ net?: number; /** when the ball was met, from ball tracking (passes) */ contactT?: number; heightM?: number | null; view?: View | "auto" } = {}): Analysis {
  const viewAuto = opt.view !== "side" && opt.view !== "front";
  let view: View = opt.view === "front" ? "front" : "side";
  const empty = (reason: string): Analysis => ({ ok: false, reason, skill, view, phases: [], metrics: [], score: null, hand: "R", jump: null, flight: null, scale: 0, cues: [] });
  if (raw.length < 8) return empty("The clip is too short. Film the whole rep, from a step before the approach to the landing.");
  const seen = raw.filter((f) => ok(f.k[L.lHip]) || ok(f.k[L.rHip])).length;
  if (seen / raw.length < 0.6) return empty("Couldn't see one player clearly enough. Film from the side with the whole body in frame and one player in view.");
  // clean the raw tracks first: swaps, glitches, gaps, then a zero-lag Butterworth (see filter.ts)
  const rawTall = pct(raw.map((f) => { const a = f.k[L.nose], b = mid(f.k[L.lAn], f.k[L.rAn]); return ok(a) && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : NaN; }), 0.85);
  const F = level(refine(raw, Number.isFinite(rawTall) ? rawTall / 0.87 : 500), Number.isFinite(rawTall) ? rawTall : 500), n = F.length, T = F.map((f) => f.t), fps = (n - 1) / Math.max(1e-6, T[n - 1] - T[0]);
  const at = (i: number, j: number) => F[i].k[j];
  const hip = (i: number) => mid(at(i, L.lHip), at(i, L.rHip));
  const ank = (i: number) => mid(at(i, L.lAn), at(i, L.rAn));
  const foot = (i: number) => { let y = -Infinity; for (const j of [L.lAn, L.rAn, L.lHeel, L.rHeel, L.lToe, L.rToe]) { const p = at(i, j); if (ok(p)) y = Math.max(y, p[1]); } return Number.isFinite(y) ? y : NaN; };
  const footOf = (i: number, side: "l" | "r") => { let y = -Infinity; for (const j of side === "l" ? [L.lAn, L.lHeel, L.lToe] : [L.rAn, L.rHeel, L.rToe]) { const p = at(i, j); if (ok(p)) y = Math.max(y, p[1]); } return Number.isFinite(y) ? y : NaN; };
  // joint angles in 3D when the model gives world points (true angles whatever the camera angle), else in the picture
  const ang = (i: number, a: number, b: number, c: number) => {
    const w = F[i].w, p = w?.[a], q = w?.[b], r = w?.[c];
    if (p && q && r && ok(at(i, a)) && ok(at(i, b)) && ok(at(i, c))) {
      const v1 = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], v2 = [r[0] - q[0], r[1] - q[1], r[2] - q[2]], nn = Math.hypot(...v1) * Math.hypot(...v2);
      if (nn > 0) return (Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / nn))) * 180) / Math.PI;
    }
    return angle(at(i, a), at(i, b), at(i, c));
  };
  const bothDown = (i: number) => { const a = footOf(i, "l"), b = footOf(i, "r"), lv = 0.6 * thr; return !(a < ground - lv) && !(b < ground - lv); };
  const knee = (i: number) => { const a = ang(i, L.lHip, L.lKn, L.lAn), b = ang(i, L.rHip, L.rKn, L.rAn); return a != null && b != null ? Math.min(a, b) : a ?? b; };

  // scale: nose to ankles is about 87% of standing height
  const tall = pct(F.map((f, i) => { const a = at(i, L.nose), b = ank(i); return ok(a) && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : NaN; }), 0.85);
  if (!Number.isFinite(tall) || tall < 20) return empty("The player is too small in the frame. Get closer so the body fills most of the picture.");
  const bodyPx = tall / 0.87, heightM = opt.heightM && opt.heightM > 1.2 ? opt.heightM : 1.7, scale = heightM / bodyPx;
  // which way the camera faced: from the side the shoulders and hips overlap; from the front (or back) they're wide
  if (viewAuto) { const wide = pct(F.map((f) => { const a = f.k[L.lSh], b = f.k[L.rSh], c = f.k[L.lHip], d = f.k[L.rHip]; return ok(a) && ok(b) && ok(c) && ok(d) ? (Math.abs(a[0] - b[0]) + Math.abs(c[0] - d[0])) / 2 / bodyPx : NaN; }), 0.5); view = Number.isFinite(wide) && wide > 0.13 ? "front" : "side"; }

  // flight: the longest run where even the lowest foot is clearly off the floor
  const feet = F.map((_, i) => foot(i)), ground = pct(feet, 0.9), thr = 0.035 * bodyPx;
  const air = feet.map((y) => Number.isFinite(y) && y < ground - thr);
  let best: [number, number] | null = null;
  for (let i = 0; i < n; i++) { if (!air[i]) continue; let j = i; while (j + 1 < n && air[j + 1]) j++; if (!best || j - i > best[1] - best[0]) best = [i, j]; i = j; }
  const cross = (i0: number, i1: number, ys: number[]) => { const a = ys[i0], b = ys[i1], lvl = ground - thr; if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return T[i1]; const f = (a - lvl) / (a - b); return T[i0] + (T[i1] - T[i0]) * Math.max(0, Math.min(1, f)); };
  let takeoff: number | null = null, landing: number | null = null, tTake = 0, tLand = 0;
  if (best && best[1] - best[0] >= 2 && best[0] > 0 && best[1] < n - 1) {
    takeoff = best[0]; landing = best[1] + 1;
    tTake = cross(best[0] - 1, best[0], feet); tLand = cross(best[1], best[1] + 1, feet);
  }
  // the feet are caught a few centimeters up, after the real takeoff and before the real landing: add that time back
  // (rising thr meters takes thr/v seconds, with takeoff speed v = g·t/2), solving t² − tm·t − 4·thr/g = 0
  const thrM = thr * scale;
  let flight = takeoff != null ? (() => { const fm = tLand - tTake; return (fm + Math.sqrt(fm * fm + (16 * thrM) / G)) / 2; })() : null;
  if (flight != null && (flight < 0.12 || flight > 1.3)) { flight = null; takeoff = landing = null; }
  let jump = flight != null ? (G * flight * flight) / 8 : null;
  // every flight in the clip (jump tests have several), with the same edge correction
  const runs: { a: number; b: number; tT: number; tL: number; fl: number; h: number; fromStart: boolean }[] = [];
  for (let i = 0; i < n; i++) { if (!air[i]) continue; let j = i; while (j + 1 < n && air[j + 1]) j++;
    if (j - i >= 2 && j < n - 1) { const tT = i > 0 ? cross(i - 1, i, feet) : T[0], tL = cross(j, j + 1, feet), fm = tL - tT, fl = (fm + Math.sqrt(fm * fm + (16 * thrM) / G)) / 2; runs.push({ a: i, b: j + 1, tT, tL, fl, h: (G * fl * fl) / 8, fromStart: i === 0 }); }
    i = j; }
  // the body's center of mass, frame by frame
  const COM = F.map((f) => centerOfMass(f.k));
  let test: Analysis["test"], seq: Analysis["seq"], steps: Analysis["steps"];

  const inFlight = (i: number) => takeoff != null && i >= takeoff && i < landing!;
  const range = (a: number, b: number) => { const out: number[] = []; for (let i = Math.max(0, a); i <= Math.min(n - 1, b); i++) out.push(i); return out; };
  const argBy = (is: number[], f: (i: number) => number, mode: "min" | "max") => { let bi = -1, bv = mode === "min" ? Infinity : -Infinity; for (const i of is) { const v = f(i); if (!Number.isFinite(v)) continue; if (mode === "min" ? v < bv : v > bv) { bv = v; bi = i; } } return bi < 0 ? null : bi; };
  const secs = (s: number) => Math.max(1, Math.round(s * fps));

  // which hand hits or sets: the one that gets highest
  const wristY = (i: number, s: "L" | "R") => { const p = at(i, s === "L" ? L.lWr : L.rWr); return ok(p) ? p[1] : NaN; };
  const span = takeoff != null ? range(takeoff, landing!) : range(0, n - 1);
  const minL = Math.min(...span.map((i) => wristY(i, "L")).filter(Number.isFinite)), minR = Math.min(...span.map((i) => wristY(i, "R")).filter(Number.isFinite));
  // on a serve the toss arm reaches about as high as the hitting arm; then the hitting hand is the one that swings fastest
  const wrSpeed = (j: number) => Math.max(0, ...span.map((i) => { const a = at(Math.max(0, i - 1), j), b = at(Math.min(n - 1, i + 1), j); return ok(a) && ok(b) ? Math.hypot(b[0] - a[0], b[1] - a[1]) : NaN; }).filter(Number.isFinite));
  // on an attack both arms go up, and smoothing blunts the hitting wrist's quick peak, so the higher hand can be the
  // off arm; the hitting hand is the one that travels farthest above her head (the swing itself)
  const overHead = (j: number) => span.reduce((acc, i) => { if (i === 0) return acc; const a = at(i - 1, j), b = at(i, j), h = at(i, L.nose); return ok(a) && ok(b) && ok(h) && b[1] < h[1] ? acc + Math.hypot(b[0] - a[0], b[1] - a[1]) : acc; }, 0);
  const oL = skill === "attack" ? overHead(L.lWr) : 0, oR = skill === "attack" ? overHead(L.rWr) : 0;
  const hand: "L" | "R" = skill === "serve" && Math.abs(minL - minR) < 0.06 * bodyPx ? (wrSpeed(L.lWr) > wrSpeed(L.rWr) ? "L" : "R")
    : skill === "attack" && (oL > 0 || oR > 0) && Math.abs(oL - oR) > 0.1 * Math.max(oL, oR) ? (oL > oR ? "L" : "R") : minL < minR ? "L" : "R";
  const S = hand === "L" ? { sh: L.lSh, el: L.lEl, wr: L.lWr, ix: L.lIx, osh: L.rSh, owr: L.rWr } : { sh: L.rSh, el: L.rEl, wr: L.rWr, ix: L.rIx, osh: L.lSh, owr: L.lWr };

  // travel direction (approach) from hip movement over the clip
  const h0 = hip(0), hN = hip(takeoff ?? n - 1), dir = h0 && hN && Math.abs(hN[0] - h0[0]) > 0.05 * bodyPx ? Math.sign(hN[0] - h0[0]) : (() => { const no = at(0, L.nose), sh = mid(at(0, L.lSh), at(0, L.rSh)); return ok(no) && sh ? Math.sign(no[0] - sh[0]) || 1 : 1; })();
  const speedOf = (j: number | "hip", i: number) => { const a = i > 0 ? i - 1 : i, b = i < n - 1 ? i + 1 : i; const p = j === "hip" ? hip(a) : at(a, j), q = j === "hip" ? hip(b) : at(b, j); return ok(p) && ok(q) && b > a ? (Math.hypot(q[0] - p[0], q[1] - p[1]) * scale) / (T[b] - T[a]) : NaN; };

  const phases: Phase[] = [], metrics: Metric[] = [];
  const ph = (id: string, label: string, i: number | null) => { if (i != null) phases.push({ id, label, i, t: T[i] }); };
  // ---------- the landing, checked like the Landing Error Scoring System (LESS), the standard ACL-risk screen ----------
  // From the side: knee, hip and trunk bend as the feet touch, toes first, and how much she sinks after. From the front:
  // knees caving in (the frontal plane projection angle), trunk leaning sideways, stance width, and even loading.
  const trunkFwd = (i: number) => { const sh = mid(at(i, L.lSh), at(i, L.rSh)), hp = hip(i); return sh && hp ? (Math.atan2((sh[0] - hp[0]) * dir, hp[1] - sh[1]) * 180) / Math.PI : null; };
  const midX = (i: number) => hip(i)?.[0] ?? NaN;
  /** Knee caving in for one leg (degrees, + = the knee falls inside the line from hip to ankle). Front view only. */
  const fppa = (i: number, side: "l" | "r") => {
    const h = at(i, side === "l" ? L.lHip : L.rHip), k = at(i, side === "l" ? L.lKn : L.rKn), a = at(i, side === "l" ? L.lAn : L.rAn);
    const d = angle(h, k, a); if (d == null || !ok(h) || !ok(k) || !ok(a)) return null;
    const f = (k[1] - h[1]) / ((a[1] - h[1]) || 1), lineX = h[0] + (a[0] - h[0]) * f, m = midX(i);
    const medial = Math.abs(k[0] - m) < Math.abs(lineX - m);
    return (medial ? 1 : -1) * (180 - d);
  };
  const landingMetrics = () => {
    if (landing == null) return;
    const ic = landing, after = range(ic, ic + secs(0.4)), deep = argBy(after, (k) => knee(k) ?? NaN, "min") ?? ic, kMin = knee(deep);
    const kv = kMin != null ? Math.round(kMin) : null;
    const side = view === "side";
    const lv = 0.6 * thr, landT = (s: "l" | "r") => { const ys = F.map((_, i) => footOf(i, s)); for (let i = Math.max(1, takeoff! + 1); i < n; i++) if (Number.isFinite(ys[i]) && ys[i] >= ground - lv && i >= ic - 2) return T[i]; return null; };
    const ta = landT("l"), tb = landT("r"), gap = ta != null && tb != null ? Math.abs(ta - tb) : null;
    metrics.push(metric("two-feet", "Both feet land together", gap, gap != null ? (gap <= 0.04 ? "Together" : `${Math.round(gap * 1000)} ms apart`) : "", "Within 60 ms", gap == null ? "info" : gap <= 0.06 ? "good" : gap <= 0.12 ? "ok" : "work", "Land on two feet at once; landing on one leg is a common way ankles and knees get hurt."));
    if (side) {
      const k0 = knee(ic), k0v = k0 != null ? Math.round(180 - k0) : null;
      metrics.push(metric("ic-knee", "Knees bent as the feet touch", k0v, `${k0v}° of bend`, "30° or more", band(k0v, 30, 180, 20, 180), "Reach for the floor with bent knees, not straight legs. Landing straight-legged is the most common landing error tied to ACL injuries."));
      const hipAng = (i: number) => { const a1 = ang(i, L.lSh, L.lHip, L.lKn), a2 = ang(i, L.rSh, L.rHip, L.rKn); return a1 != null && a2 != null ? Math.min(a1, a2) : a1 ?? a2; };
      const h0 = hipAng(ic), h0v = h0 != null ? Math.round(180 - h0) : null;
      metrics.push(metric("ic-hip", "Hips bent as the feet touch", h0v, `${h0v}° of bend`, "15° or more", band(h0v, 15, 180, 8, 180), "Sit the hips back as you land, so the big hip muscles help absorb it."));
      const t0 = trunkFwd(ic), t0v = t0 != null ? Math.round(t0) : null;
      metrics.push(metric("ic-trunk", "Chest over the knees as the feet touch", t0v, t0v != null ? (t0v >= 0 ? `${t0v}° forward` : `${-t0v}° back`) : "", "Leaning a little forward", band(t0v, 5, 60, 0, 60), "Land with the chest slightly forward over the knees. Landing upright or leaning back puts the load on the knee ligaments."));
      const toe = at(ic, dir > 0 ? L.rToe : L.lToe) || at(ic, L.lToe), heel = at(ic, dir > 0 ? L.rHeel : L.lHeel) || at(ic, L.lHeel);
      const tf = ok(toe) && ok(heel) ? (toe[1] - heel[1]) / bodyPx : null;
      metrics.push(metric("toe-heel", "Lands toes first", tf, tf != null ? (tf > 0.01 ? "Toes first" : tf > -0.01 ? "Flat-footed" : "Heels first") : "", "Toes, then heels", band(tf, 0.01, 1, -0.01, 1), "Land on the balls of the feet and roll back to the heels. Flat-footed or heel-first landings send the shock straight up into the knees."));
      const disp = k0 != null && kMin != null ? Math.round(k0 - kMin) : null;
      metrics.push(metric("knee-disp", "Sinks into the landing", disp, `${disp}° more knee bend`, "45° or more", band(disp, 45, 180, 30, 180), "Keep bending after the feet touch, soaking up the landing over a fraction of a second. A stiff landing stops in a few degrees."));
      const tD = t0 != null ? trunkFwd(deep) : null, td = tD != null && t0 != null ? Math.round(tD - t0) : null;
      metrics.push(metric("trunk-disp", "Chest keeps coming forward", td, `${td}° more`, "Some", band(td, 3, 90, 0, 90), "Let the chest keep folding forward as you sink; staying upright makes the knees do all the work."));
      metrics.push(metric("land-knee", "Deepest knee bend", kv, `${kv}°`, "140° or less", kv == null ? "info" : kv <= 140 ? "good" : kv <= 155 ? "ok" : "work", "Land soft: hips back and knees bent, so the legs take the landing, not the knees and back."));
    } else {
      const v0 = [fppa(ic, "l"), fppa(ic, "r")].filter((x): x is number => x != null), vmax = after.flatMap((i) => [fppa(i, "l"), fppa(i, "r")]).filter((x): x is number => x != null);
      const vi = v0.length ? Math.round(Math.max(...v0)) : null, vm = vmax.length ? Math.round(Math.max(...vmax)) : null;
      metrics.push(metric("valgus-ic", "Knees over the feet on landing", vi, vi != null ? (vi > 2 ? `Caving in ${vi}°` : "Over the feet") : "", "Under 8° in", band(vi, -90, 8, -90, 13), "Knees should land straight over the middle of the feet. Knees falling inward is the movement most tied to ACL tears in volleyball players."));
      metrics.push(metric("valgus", "Knees stay out through the landing", vm, vm != null ? (vm > 2 ? `Caving in up to ${vm}°` : "Stay out") : "", "Under 10° in", band(vm, -90, 10, -90, 15), "Push the knees out over the toes all the way down. Strong hips (side planks, banded walks) fix this more than reminders do."));
      const k0 = [at(ic, L.lKn), at(ic, L.rKn)], a0 = [at(ic, L.lAn), at(ic, L.rAn)];
      const sep = ok(k0[0]) && ok(k0[1]) && ok(a0[0]) && ok(a0[1]) ? Math.abs(k0[0][0] - k0[1][0]) / Math.max(1, Math.abs(a0[0][0] - a0[1][0])) : null;
      if (sep != null) metrics.push(metric("sep", "Knee to ankle width", sep, `${Math.round(sep * 100)}%`, "100% or more", "info", "Knee width divided by ankle width at landing, a second measure of knees caving in. Under about 80% is a flag."));
      const sh = mid(at(ic, L.lSh), at(ic, L.rSh)), hp = hip(ic), lat = sh && hp ? Math.round(Math.abs((Math.atan2(sh[0] - hp[0], hp[1] - sh[1]) * 180) / Math.PI)) : null;
      metrics.push(metric("lat-trunk", "Trunk upright side to side", lat, `${lat}° lean`, "Under 6°", band(lat, 0, 6, 0, 11), "Land with the trunk centered over both legs. Leaning to one side loads that knee much harder."));
      const ls = at(ic, L.lSh), rs = at(ic, L.rSh), la = at(ic, L.lAn), ra = at(ic, L.rAn), st = ok(ls) && ok(rs) && ok(la) && ok(ra) ? Math.abs(la[0] - ra[0]) / Math.max(1, Math.abs(ls[0] - rs[0])) : null;
      metrics.push(metric("stance", "Feet about shoulder width", st, st != null ? (st < 0.8 ? "Narrow" : st > 1.45 ? "Wide" : "Shoulder width") : "", "About shoulder width", band(st, 0.8, 1.45, 0.65, 1.7), "Land with the feet about shoulder width apart. Narrow landings let the knees cave; very wide ones are unstable."));
      const kl = ang(deep, L.lHip, L.lKn, L.lAn), kr = ang(deep, L.rHip, L.rKn, L.rAn), asym = kl != null && kr != null ? Math.round(Math.abs(kl - kr)) : null;
      metrics.push(metric("asym", "Both legs take the landing", asym, `${asym}° difference`, "Under 10°", band(asym, 0, 10, 0, 18), "Share the landing between both legs. Favoring one leg often hides an old injury or a weak side."));
    }
    // the screen in one line: how many of these landing checks were flagged
    const ids = side ? ["two-feet", "ic-knee", "ic-hip", "ic-trunk", "toe-heel", "knee-disp", "trunk-disp"] : ["two-feet", "valgus-ic", "valgus", "lat-trunk", "stance", "asym"];
    const checked = metrics.filter((m) => ids.includes(m.id) && m.value != null), errs = checked.filter((m) => m.status === "work").length;
    if (checked.length >= 3) metrics.push(metric("landing-screen", "Landing screen", errs, `${errs} of ${checked.length} flagged`, side ? "0–1 (also film one from the front)" : "0–1 (also film one from the side)", errs <= 1 ? "good" : errs <= 2 ? "ok" : "work", side ? "From the side this checks bend, toes-first and absorption. Film a landing from the front to also check knees caving in, trunk lean and stance." : "From the front this checks knees caving in, lean, stance and both legs. Film a landing from the side to also check knee bend, toes-first and absorption."));
  };
  const jumpMetric = () => metrics.push(metric("jump", "Jump height", jump, `${inches(jump || 0)} in`, "Track it over time", "info", "From hang time, so it's accurate without any calibration. Compare it rep to rep and month to month."));

  let style: Analysis["style"];
  if (skill === "attack") {
    // ---------- the spike, phase by phase: approach, arms back, takeoff, bow and arrow, contact, snap, landing ----------
    if (takeoff == null) return { ...empty("Didn't see a jump. Keep the feet in frame through the takeoff and landing."), skill };
    // from the front, forward/back distances can't be seen, so those checks wait for a side view
    const SIDE_ONLY = ["approach", "accel", "brake", "arms-back", "draw", "in-front", "drift", "trunk-snap", "hand-speed"];
    const add = (g: string, m: Metric) => { if (view === "front" && SIDE_ONLY.includes(m.id)) return; m.group = g; metrics.push(m); };
    // the plant: the deepest knee bend while both feet are down (a swinging leg bends deeper, but it isn't loading)
    const plant = argBy(range(takeoff - secs(0.6), takeoff - 1), (i) => (bothDown(i) ? knee(i) ?? NaN : NaN), "min") ?? argBy(range(takeoff - secs(0.6), takeoff - 1), (i) => knee(i) ?? NaN, "min");
    const peak = argBy(range(takeoff, landing! - 1), (i) => hip(i)?.[1] ?? NaN, "min");
    const contact = argBy(range(takeoff, landing! - 1), (i) => wristY(i, hand), "min");
    const elBack = (i: number) => { const s0 = at(i, S.sh), e = at(i, S.el); return ok(s0) && ok(e) ? (-(e[0] - s0[0]) * dir) / bodyPx : NaN; };
    const elUp = (i: number) => { const s0 = at(i, S.sh), e = at(i, S.el); return ok(s0) && ok(e) ? (s0[1] - e[1]) / bodyPx : NaN; };
    const draw = contact != null && contact > takeoff ? argBy(range(takeoff, contact - 1), elBack, "max") : null;
    const snap = contact != null ? Math.min(landing! - 1, contact + secs(0.08)) : null;
    ph("plant", "Arms back", plant); ph("takeoff", "Takeoff", takeoff); ph("draw", "Bow and arrow", draw); ph("contact", "Contact", contact); ph("snap", "Snap", snap); ph("landing", "Landing", landing);
    jumpMetric(); metrics[metrics.length - 1].group = "Jump";
    const elbowAt = (i: number) => ang(i, S.sh, S.el, S.wr);
    if (plant != null) {
      // approach: speed, speeding up, heels ahead of the hips, the load, arms back low
      const p0 = Math.max(0, plant - secs(0.45)), a = hip(p0), b = hip(plant), v = a && b && plant > p0 ? (Math.abs(b[0] - a[0]) * scale) / (T[plant] - T[p0]) : null;
      add("Approach", metric("approach", "Approach speed", v, `${v?.toFixed(1)} m/s`, "3.0–4.5 m/s", band(v, 3, 4.8, 2.3, 5.5), "Speed in the approach turns into height. Elite hitters reach about 4 m/s by the plant."));
      const q = (i0: number, i1: number) => { const x0 = hip(Math.max(0, i0)), x1 = hip(Math.max(0, i1)); return x0 && x1 && i1 > i0 ? Math.abs(x1[0] - x0[0]) / (T[Math.max(0, i1)] - T[Math.max(0, i0)]) : NaN; };
      // speed over the last steps, before the plant itself brakes the run
      const late = q(plant - secs(0.3), plant - secs(0.08)), early = q(plant - secs(0.6), plant - secs(0.3)), acc = Number.isFinite(late) && Number.isFinite(early) && early > 0 ? late / early : null;
      add("Approach", metric("accel", "Speeding up into the plant", acc, acc != null ? (acc >= 1 ? "Speeding up" : `Slowing down (${Math.round((1 - acc) * 100)}%)`) : "", "Last steps the fastest", band(acc, 0.95, 9, 0.8, 9), "Start slow and finish fast: the last two steps are the quickest. Slowing into the plant leaks height."));
      const hp = hip(plant), an = ank(plant), lean = hp && an ? Math.round((Math.atan2((an[0] - hp[0]) * dir, an[1] - hp[1]) * 180) / Math.PI) : null;
      add("Approach", metric("brake", "Heels plant ahead of the hips", lean, `${lean}° ahead`, "15–40°", band(lean, 15, 40, 8, 48), "Make the second-to-last step long and plant the heels out in front of the hips. That brakes the run and turns forward speed into lift."));
      const k = knee(plant), kv = k != null ? Math.round(k) : null;
      add("Approach", metric("load", "Knee bend at the plant", kv, `${kv}°`, "90–130°", band(kv, 90, 130, 80, 145), kv != null && kv > 130 ? "Load deeper: sit into the plant so the legs can push. Too straight, and the jump comes from the back." : "A deep, quick load. Too deep and the takeoff slows down; aim for a fast bounce out of it."));
      const w1 = at(plant, L.lWr), w2 = at(plant, L.rWr), shY = mid(at(plant, L.lSh), at(plant, L.rSh))?.[1];
      const behind = hp && ok(w1) && ok(w2) ? ((w1[0] - hp[0]) * dir < 0 ? 1 : 0) + ((w2[0] - hp[0]) * dir < 0 ? 1 : 0) : null;
      const low = ok(w1) && ok(w2) && shY != null ? w1[1] > shY + 0.05 * bodyPx && w2[1] > shY + 0.05 * bodyPx : false;
      add("Approach", metric("arms-back", "Both arms back and low at the plant", behind, behind === 2 ? (low ? "Back and low" : "Back, but high") : behind === 1 ? "One arm" : "No", "Both behind the hips, below the shoulders", behind == null ? "info" : behind === 2 && low ? "good" : behind >= 1 ? "ok" : "work", "On the last step swing both arms back low and long, behind the hips. That's the bow being drawn: the bigger the swing back, the harder the arms drive you up."));
      const kt = knee(Math.max(0, takeoff - 1)), ktv = kt != null ? Math.round(kt) : null;
      const prop = T[takeoff] - T[plant];
      add("Approach", metric("propel", "Quick off the plant", prop, `${Math.round(prop * 1000)} ms`, "100–220 ms", band(prop, 0.08, 0.22, 0.06, 0.3), "Bounce out of the plant: load and explode in one quick motion. Sitting in the bottom of the plant wastes the stretch the approach built."));
      const kv2 = range(plant, takeoff).map((i) => { const a0 = knee(Math.max(0, i - 1)), a1 = knee(Math.min(n - 1, i + 1)); return a0 != null && a1 != null ? (a1 - a0) / (T[Math.min(n - 1, i + 1)] - T[Math.max(0, i - 1)]) : NaN; }).filter(Number.isFinite);
      const legDrive = kv2.length ? Math.round(Math.max(...kv2)) : null;
      if (legDrive != null && legDrive > 0) add("Approach", metric("leg-drive", "Leg drive speed", legDrive, `${legDrive}°/s`, "Faster is higher", "info", "How fast the knees straighten on the takeoff. Research ties this speed directly to jump height; it climbs with plyometrics and a faster approach."));
      if (view === "front") {
        const pv = [fppa(plant, "l"), fppa(plant, "r")].filter((x): x is number => x != null), pvm = pv.length ? Math.round(Math.max(...pv)) : null;
        add("Approach", metric("valgus-plant", "Knees over the feet at the plant", pvm, pvm != null ? (pvm > 2 ? `Caving in ${pvm}°` : "Over the feet") : "", "Under 10° in", band(pvm, -90, 10, -90, 15), "Plant with the knees tracking over the toes. Knees falling in on the plant leaks power and strains the knee."));
      }
      // footwork, side view: each foot's touchdowns through the approach. The step into the second-to-last foot is the
      // long orientation step (with the knees' extension speed, it predicted jump height in elite women: Fuchs et al.,
      // 2019); the closing step that follows should be quick (Kuhlmann et al.: drop and turn the body fast).
      if (view === "side") {
        const lv = 0.5 * thr, downs: { t: number; x: number; sd: "l" | "r" }[] = [];
        for (const sd of ["l", "r"] as const) { let was = true;
          for (let i = Math.max(0, plant - secs(1.6)); i <= Math.min(n - 1, plant + secs(0.04)); i++) { const y = footOf(i, sd), on = Number.isFinite(y) && y >= ground - lv;
            if (on && !was) { const ax = at(i, sd === "l" ? L.lAn : L.rAn); if (ok(ax)) downs.push({ t: T[i], x: ax[0], sd }); } was = on; } }
        downs.sort((a, b) => a.t - b.t);
        const m = downs.length, pen = downs[m - 2], last = downs[m - 1], prior = downs[m - 3];
        steps = downs.map((d, k) => ({ t: d.t, x: d.x, y: ground, sd: d.sd, m: k > 0 && downs[k - 1].sd !== d.sd ? Math.abs(d.x - downs[k - 1].x) * scale : undefined }));
        if (m >= 2) add("Approach", metric("steps", "Approach steps", m, `${m} steps`, "3 or 4", "info", "Counted from the feet touching down. Most hitters use three or four; the last two (the long step and the close) matter most."));
        if (pen && prior && pen.sd !== prior.sd) {
          const bh = Math.abs(pen.x - prior.x) / bodyPx;
          add("Approach", metric("orient-step", "Long second-to-last step", bh, `${(bh * heightM).toFixed(2)} m, ${bh.toFixed(2)}× their height`, "About ¾ of their height", band(bh, 0.6, 1.15, 0.45, 1.3), "Make the second-to-last step the big one: long and fast, reaching out with the heel. In elite women its length was one of the two best predictors of jump height."));
        }
        if (pen && last && pen.sd !== last.sd) { const ct = last.t - pen.t; add("Approach", metric("close-time", "Quick closing step", ct, `${Math.round(ct * 1000)} ms between feet`, "Quick: the second foot right after the first", "info", "After the big step, snap the other foot down beside it. A quick close keeps the speed the approach built.")); }
        // the drop: how fast the body's center sinks into the plant, and how quickly it turns around and rises
        const vy = range(Math.max(1, plant - secs(0.35)), Math.min(n - 2, takeoff)).map((i) => { const a0 = COM[i - 1], a1 = COM[i + 1]; return { i, v: a0 && a1 ? ((a1[1] - a0[1]) * scale) / (T[i + 1] - T[i - 1]) : NaN }; }).filter((x) => Number.isFinite(x.v));
        if (vy.length > 3) { const dn = vy.reduce((a, b) => (b.v > a.v ? b : a)), up = vy.find((x) => x.i > dn.i && x.v < 0);
          if (dn.v > 0.1 && up) add("Approach", metric("com-drop", "Drop and turn", dn.v, `Drops at ${dn.v.toFixed(1)} m/s, turns up in ${Math.round((T[up.i] - T[dn.i]) * 1000)} ms`, "Fast down, fast turn", "info", "How fast the center of mass sinks into the plant and how quickly it turns around. Researchers found the faster both happen, the higher the jump.")); }
      }
      add("Approach", metric("extend", "Full extension at takeoff", ktv, `${ktv}°`, "160° or straighter", band(ktv, 160, 181, 150, 181), "Push all the way through the floor: ankles, knees and hips straight as you leave the ground."));
    }
    if (contact != null) {
      // arm swing: both arms up, the draw (elbow high and back, hand by the ear), off arm up, elbow leads the hand
      const iu = Math.min(contact, takeoff + secs(0.12)), up2 = [L.lWr, L.rWr].filter((w) => { const p = at(iu, w), sh = at(iu, w === L.lWr ? L.lSh : L.rSh); return ok(p) && ok(sh) && p[1] < sh[1]; }).length;
      add("Arm swing", metric("arms-up", "Both arms drive up together", up2, up2 === 2 ? "Both" : up2 === 1 ? "One" : "Neither", "Both above the shoulders just after takeoff", up2 === 2 ? "good" : up2 === 1 ? "ok" : "work", "Throw both arms up hard together as you leave the floor; arms that lag behind cost inches."));
      if (draw != null) {
        // the elbow at its lowest while it's drawn back (behind the shoulder, before contact): one frame at the
        // farthest-back point can catch it on the way down; a low elbow shows across the whole draw
        const drawn = range(takeoff, contact).filter((i) => elBack(i) > 0.01), evs = drawn.map(elUp).filter(Number.isFinite);
        const ev = evs.length ? Math.min(...evs) : elUp(draw);
        add("Arm swing", metric("bow", "Bow and arrow: elbow high", Number.isFinite(ev) ? ev : null, ev >= 0.03 ? "Above the shoulder" : ev >= -0.03 ? "Level with the shoulder" : "Below the shoulder", "Above the shoulder", band(Number.isFinite(ev) ? ev : null, 0.03, 1, -0.05, 1), "Draw the hitting elbow back high, at ear level. A low elbow means a low, slow arm."));
        const eb = elBack(draw);
        add("Arm swing", metric("draw", "Bow and arrow: elbow drawn back", Number.isFinite(eb) ? eb : null, eb > 0 ? `${Math.round(eb * heightM * 100)} cm behind the shoulder` : "Not behind the shoulder", "Behind the shoulder", band(Number.isFinite(eb) ? eb : null, 0.04, 1, 0, 1), "Pull the hitting elbow back behind the shoulder like drawing a bow, shoulders turned sideways to the net."));
        const ea = elbowAt(draw), eav = ea != null ? Math.round(ea) : null;
        add("Arm swing", metric("ear", "Hand up by the ear", eav, `${eav}° at the elbow`, "60–120°", band(eav, 60, 120, 45, 140), "At the top of the draw the hand is up by the ear, elbow bent about 90°, ready to whip. A straight arm at the back is a slow, long lever."));
      }
      const upAt = (i: number) => { const ow = at(i, S.owr), os = at(i, S.osh); return ok(ow) && ok(os) ? (os[1] - ow[1]) / bodyPx : NaN; };
      const ui = argBy(range(takeoff, contact), upAt, "max"), up = ui != null ? upAt(ui) : null;
      add("Arm swing", metric("lead-arm", "Off arm reaches for the ball", up, up != null ? (up > 0 ? "Up" : "Down") : "", "Above the shoulder", band(up, 0, 2, -0.05, 2), "Reach the non-hitting arm up toward the ball to aim, then pull it down to the chest as you swing. It speeds the hitting arm."));
      const win = range(draw ?? takeoff, Math.min(n - 1, contact + secs(0.04)));
      const iE = argBy(win, (i) => speedOf(S.el, i), "max"), iW = argBy(win, (i) => speedOf(S.wr, i), "max");
      // each peak placed between frames (a parabola through the three samples around it): at 30 fps both peaks often
      // land on the same frame, and the few milliseconds between them are the whole story
      const sub = (j: number, i: number | null) => { if (i == null) return null; const a0 = speedOf(j, i - 1), a1 = speedOf(j, i), a2 = speedOf(j, i + 1); if (![a0, a1, a2].every(Number.isFinite) || i < 1 || i >= n - 1) return T[i]; const d = a0 - 2 * a1 + a2; const off = d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a0 - a2)) / d)) : 0; return off >= 0 ? T[i] + off * (T[i + 1] - T[i]) : T[i] + off * (T[i] - T[i - 1]); };
      const tE = sub(S.el, iE), tW = sub(S.wr, iW), lead = tE != null && tW != null ? tW - tE : null;
      add("Arm swing", metric("whip", "Elbow leads, hand follows", lead, lead != null ? (lead > 0.005 ? `Elbow ${Math.round(lead * 1000)} ms first` : lead < -0.005 ? "Hand first" : "Together") : "", "Elbow peaks before the hand", band(lead, 0.012, 1, 0, 1), "Lead with the elbow, then let the forearm and hand whip through. Arm-only swings (hand first) are slower and harder on the shoulder."));
      const hv = Math.max(...range(contact - secs(0.15), contact + secs(0.1)).map((i) => speedOf(S.wr, i)).filter(Number.isFinite));
      if (Number.isFinite(hv)) add("Arm swing", metric("hand-speed", "Hand speed", hv, `${hv.toFixed(1)} m/s`, "Higher is a faster arm", "info", "An estimate; phone video blurs the fastest arms, so film in slow motion (120 or 240 fps) for the best number."));
      // contact: long arm, high, in front, at the top of the jump; then the snap and follow-through
      const ev2 = elbowAt(contact), evv = ev2 != null ? Math.round(ev2) : null;
      add("Contact", metric("reach", "Arm extension at contact", evv, `${evv}°`, "155° or more", band(evv, 155, 181, 140, 181), "Contact with a long arm at the top of the reach; a bent elbow costs height and power."));
      // the moment of contact between frames: the top of the hand's path (a parabola through the frames around it), and
      // the shoulder and hand there; the hand moves fast through contact, so the nearest frame alone swings by inches
      const cy0 = at(contact - 1, S.wr), cy1 = at(contact, S.wr), cy2 = at(contact + 1, S.wr);
      const cOff = ok(cy0) && ok(cy1) && ok(cy2) ? (() => { const d = cy0[1] - 2 * cy1[1] + cy2[1]; return d > 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (cy0[1] - cy2[1])) / d)) : 0; })() : 0;
      const atC = (j: number): Pt | null => { const i2 = cOff >= 0 ? contact + 1 : contact - 1, u = Math.abs(cOff), p = at(contact, j), q = at(i2, j); return ok(p) && ok(q) ? [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2]] : p; };
      const no = at(contact, L.nose), wr = atC(S.wr), sh = atC(S.sh), hi = ok(no) && ok(wr) ? (no[1] - wr[1]) / bodyPx : null;
      add("Contact", metric("high", "High contact", hi, hi != null ? (hi >= 0.2 ? "Full reach" : hi >= 0.13 ? "A little low" : "Low") : "", "Hand at full reach above the head", band(hi, 0.2, 2, 0.13, 2), "Hit at the very top of your reach. Every inch higher opens more of their court."));
      const fwd = ok(sh) && ok(wr) ? ((wr[0] - sh[0]) * dir) / bodyPx : null;
      add("Contact", metric("in-front", "Contact in front of the hitting shoulder", fwd, fwd != null ? (fwd >= 0 ? `${Math.round(fwd * heightM * 100)} cm in front` : `${Math.round(-fwd * heightM * 100)} cm behind`) : "", "A little in front", band(fwd, 0, 0.18, -0.04, 0.26), "Meet the ball in front of the hitting shoulder. Behind the head it goes long; too far out front it goes into the net."));
      const dtp = peak != null ? T[contact] - T[peak] : null;
      add("Contact", metric("top", "Contact at the top of the jump", dtp != null ? Math.abs(dtp) : null, dtp != null ? (Math.abs(dtp) < 0.02 ? "At the top" : `${Math.round(Math.abs(dtp) * 1000)} ms ${dtp < 0 ? "on the way up" : "on the way down"}`) : "", "Within 60 ms of the top", band(dtp != null ? Math.abs(dtp) : null, 0, 0.06, 0, 0.12), "Time the approach so you meet the ball at the top of the jump. Early and you hit on the way up; late and you're falling into the net."));
      const bend = (i: number) => angle(at(i, S.el), at(i, S.wr), at(i, S.ix));
      const b0 = bend(contact), after = range(contact, Math.min(n - 1, contact + secs(0.15))).map(bend).filter((v): v is number => v != null);
      const flex = b0 != null && after.length ? Math.round(b0 - Math.min(...after)) : null;
      add("Contact", metric("snap", "Wrist snap over the ball", flex, `${flex}° of snap`, "20° or more", band(flex, 20, 180, 10, 180), "Snap the wrist over the top of the ball, hand on top and fingers spread, for topspin that brings it down in their court."));
      const fw = range(contact, Math.min(n - 1, contact + secs(0.35))).map((i) => { const w = at(i, S.wr), s0 = at(i, S.sh); return ok(w) && ok(s0) ? (w[1] - s0[1]) / bodyPx : NaN; }).filter(Number.isFinite);
      const ft = fw.length ? Math.max(...fw) : null;
      add("Contact", metric("follow", "Follow through down", ft, ft != null ? (ft > 0.1 ? "Down past the shoulder" : "Stopped high") : "", "Hand finishes below the shoulder", band(ft, 0.1, 2, -0.05, 2), "Follow through down and across the body to the opposite hip. Stopping the arm high puts the brakes on with the shoulder."));
      // the trunk arches back on the draw, then folds forward through contact (the "jackknife" that powers the arm)
      const after2 = Math.min(n - 1, contact + secs(0.1)), tDraw = draw != null ? trunkFwd(draw) : null, tAfter = trunkFwd(after2);
      const snapT = tDraw != null && tAfter != null ? Math.round(tAfter - tDraw) : null;
      add("Contact", metric("trunk-snap", "Trunk snaps forward through contact", snapT, `${snapT}° forward`, "15° or more", band(snapT, 15, 120, 8, 120), "Arch the back slightly on the draw, then crunch forward through the ball. The core, not just the arm, makes a fast swing."));
      const shAng = ang(contact, hand === "L" ? L.lHip : L.rHip, S.sh, S.el), shv = shAng != null ? Math.round(shAng) : null;
      add("Contact", metric("arm-up", "Hitting arm up by the ear at contact", shv, `${shv}° from the body`, "150° or more", band(shv, 150, 181, 135, 181), "At contact the hitting arm is up near the ear, not out to the side. A low, side-arm contact loses height and strains the shoulder."));
      const ev = range(draw ?? takeoff, Math.min(n - 1, contact + secs(0.03))).map((i) => { const a0 = elbowAt(Math.max(0, i - 1)), a1 = elbowAt(Math.min(n - 1, i + 1)); return a0 != null && a1 != null ? (a1 - a0) / (T[Math.min(n - 1, i + 1)] - T[Math.max(0, i - 1)]) : NaN; }).filter(Number.isFinite);
      const whipV = ev.length ? Math.round(Math.max(...ev)) : null;
      if (whipV != null && whipV > 0) add("Arm swing", metric("arm-whip", "Arm whip speed", whipV, `${whipV}°/s`, "Elite hitters around 1,400°/s", "info", "How fast the elbow straightens into contact. Lab studies of skilled hitters measure about 1,400°/s; phone video undercounts the fastest arms unless it's slow motion."));
      const wz = (i: number, a: number, b: number) => { const w = F[i].w; return w?.[a] && w?.[b] ? [w[b]![0] - w[a]![0], w[b]![2] - w[a]![2]] : null; };
      if (draw != null) {
        const shl = wz(draw, L.lSh, L.rSh), hpl = wz(draw, L.lHip, L.rHip);
        if (shl && hpl) {
          let d = (Math.atan2(shl[1], shl[0]) - Math.atan2(hpl[1], hpl[0])) * 180 / Math.PI; while (d > 180) d -= 360; while (d < -180) d += 360;
          const sep = Math.round(Math.abs(d));
          add("Arm swing", metric("separation", "Hip-shoulder separation on the draw", sep, `${sep}°`, "20° or more", band(sep, 20, 90, 10, 90), "Turn the shoulders away from the net further than the hips on the draw, like winding a spring. Separation between hips and shoulders is linked to faster spikes."));
        }
      }
      const gr = ok(wr) ? (ground - wr[1]) * scale : null;
      add("Contact", metric("contact-height", "Contact height", gr, gr != null ? ftIn(gr) : "", "Higher every month", "info", `Height of the hand at contact, scaled from ${opt.heightM ? "the player's height" : "an average height (add theirs on the Team page for better numbers)"}.`));
      // which of the five arm swings the world's best use is this
      const sw = range(takeoff, contact), minEl = Math.min(...sw.map((i) => elbowAt(i) ?? 999)), maxBack = Math.max(...sw.map(elBack).filter(Number.isFinite), -1);
      const circ = sw.some((i) => { const w = at(i, S.wr), s0 = at(i, S.sh); return i > takeoff! + secs(0.05) && ok(w) && ok(s0) && w[1] > s0[1] + 0.05 * bodyPx && (w[0] - s0[0]) * dir < 0; });
      const name = circ ? "Circular" : minEl > 140 ? "Straight" : maxBack < 0.03 ? "Snap" : draw != null && elUp(draw) >= 0.03 ? "Bow and arrow, high" : "Bow and arrow, low";
      const NOTES: Record<string, string> = {
        "Bow and arrow, high": "The elbow draws back above the shoulder with the hand by the ear, then leads the swing. The textbook swing.",
        "Bow and arrow, low": "The elbow draws back at about shoulder height, then lifts and leads the swing.",
        Snap: "The arm comes up in front with the elbow bent and whips through without drawing back. Quick, and common at the top level.",
        Circular: "The arm swings down, back and around in one loop. The most common swing among Olympic hitters.",
        Straight: "The arm swings back and up nearly straight. Rare at the top level, and a long, slow lever.",
      };
      style = { name, note: NOTES[name] };
    }
    // the kinematic sequence (as in pitching and golf labs): power should flow from the trunk out to the hand, each
    // link peaking in speed just after the one before it. Side view only: these turns are in the camera's plane.
    if (contact != null && draw != null && view === "side") {
      const idx = range(Math.max(0, draw - secs(0.12)), Math.min(n - 1, contact + secs(0.06)));
      const rate = (f: (i: number) => number | null) => idx.map((i) => { const a0 = Math.max(0, i - 1), a1 = Math.min(n - 1, i + 1), p = f(a0), q = f(a1); return p != null && q != null && a1 > a0 ? (q - p) / (T[a1] - T[a0]) : 0; });
      const raw: [string, number[]][] = [
        ["Trunk", rate(trunkFwd)],
        ["Upper arm", rate((i) => ang(i, hand === "L" ? L.lHip : L.rHip, S.sh, S.el))],
        ["Elbow", rate(elbowAt)],
        ["Hand", idx.map((i) => { const v = speedOf(S.wr, i); return Number.isFinite(v) ? v : 0; })],
      ];
      // the arm links are timed from the top of the cock (the hand's slowest moment between the draw and contact, as
      // it turns around by the ear); before that the arm is still loading, not swinging
      const hs = raw[3][1], dI = idx.indexOf(draw), cI = idx.indexOf(contact);
      let d0 = dI; for (let k = Math.max(0, dI); k < cI; k++) if (hs[k] < hs[d0]) d0 = k;
      const links = raw.map(([name, r]) => { const from = name === "Trunk" ? 0 : Math.max(0, d0), mx = Math.max(...r.slice(from)), pi = from + r.slice(from).indexOf(mx); return { name, v: r.map((x) => (mx > 0 ? Math.max(0, x) / mx : 0)), peak: T[idx[Math.max(0, pi)]] }; });
      if (idx.length >= 4 && links.every((l) => l.v.some((x) => x > 0))) {
        seq = { t: idx.map((i) => T[i]), links };
        // peaks within 10 ms (or a frame and a half) can't be told apart from video, so they count as in order
        const tol = Math.max(0.01, 1.5 / fps);
        let good = 0; for (let k = 1; k < links.length; k++) if (links[k].peak >= links[k - 1].peak - tol) good++;
        const order = links.map((l, k) => ({ l, k })).sort((a, b) => (Math.abs(a.l.peak - b.l.peak) < tol ? a.k - b.k : a.l.peak - b.l.peak)).map((x) => x.l.name).join(" → ");
        add("Arm swing", metric("sequence", "Kinematic sequence", good, order, "Trunk → Upper arm → Elbow → Hand", fps < 100 ? "info" : good === 3 ? "good" : good === 2 ? "ok" : "work", (fps < 100 ? "At this frame rate the whole swing is only a few frames, too few to time the links; film in slow motion (120 or 240 fps) to grade it. " : "") + "Power should flow from the core out: the trunk snaps first, then the upper arm, then the elbow whips straight, then the hand. A link firing out of turn is speed left on the table, and extra stress on the shoulder."));
      }
    }
    landingMetrics();
    for (const m of metrics) if (!m.group) m.group = "Landing";
    const t0 = hip(takeoff), t1 = hip(landing!), drift = t0 && t1 ? Math.abs(t1[0] - t0[0]) * scale : null;
    add("Landing", metric("drift", "Lands near the takeoff", drift, `${Math.round((drift || 0) * 100)} cm forward`, "Under 60 cm", band(drift, 0, 0.6, 0, 1), "Jump up, not forward. Floating into the net is a violation and lands you on the blocker's feet."));
  } else if (skill === "jump") {
    // ---------- jump tests: a countermovement jump, a drop jump (RSI), or the tuck jump assessment ----------
    const jumps = runs.filter((r) => !r.fromStart && r.fl >= 0.12 && r.fl <= 1.3);
    const fromBox = runs.length >= 2 && runs[0].fromStart && jumps.length >= 1;
    const kind: "cmj" | "drop" | "tuck" = fromBox ? "drop" : jumps.length >= 3 ? "tuck" : "cmj";
    if (!jumps.length) return { ...empty("Didn't see a jump. Keep the feet in frame the whole time, from standing still to the last landing."), skill };
    const peakOf = (r: { a: number; b: number }) => argBy(range(r.a, r.b - 1), (i) => hip(i)?.[1] ?? NaN, "min") ?? r.a;
    const twoFeet = (ic: number) => { const lv = 0.6 * thr, first = (sd: "l" | "r") => { for (let i = Math.max(0, ic - secs(0.08)); i < Math.min(n, ic + secs(0.2)); i++) { const y = footOf(i, sd); if (Number.isFinite(y) && y >= ground - lv) return T[i]; } return null; }; const a = first("l"), b = first("r"); return a != null && b != null ? Math.abs(a - b) : null; };
    if (kind === "cmj" || kind === "drop") {
      const r = kind === "drop" ? jumps[0] : jumps.reduce((a, b) => (b.fl > a.fl ? b : a));
      takeoff = r.a; landing = r.b; flight = r.fl; jump = r.h;
      const box = kind === "drop" ? runs[0] : null, pk = peakOf(r);
      if (box) { const top = pct(range(box.a, Math.min(box.b - 1, box.a + secs(0.2))).map((i) => feet[i]), 0.5); let off = box.a; while (off < box.b - 1 && !(feet[off] > top + 0.015 * bodyPx)) off++; ph("drop", "Off the box", Math.max(box.a, off - 1)); ph("contact", "Feet down", box.b); }
      ph("takeoff", "Takeoff", takeoff); ph("peak", "Peak", pk); ph("landing", "Landing", landing);
      jumpMetric();
      if (box) {
        // the feet are caught a few cm up on both sides of the contact; take off the time spent covering that
        const boxH = Math.max(0.05, (ground - pct(range(0, Math.min(box.b - 1, secs(0.2))).map((i) => feet[i]), 0.5)) * scale);
        const gct = Math.max(0.05, r.tT - box.tL - thrM / Math.sqrt(2 * G * boxH) - thrM / ((G * r.fl) / 2)), rsi = r.h / gct;
        metrics.push(metric("gct", "Ground contact", gct, `${Math.round(gct * 1000)} ms`, "Under 250 ms", band(gct, 0, 0.25, 0, 0.32), "Spend as little time on the floor as you can: land and bounce, like the floor is hot. Over a quarter second and it's two movements, not one."));
        metrics.push(metric("rsi", "Reactive strength (RSI)", rsi, rsi.toFixed(2), "1.5 or more", band(rsi, 1.5, 9, 0.9, 9), "Jump height divided by contact time: how springy they are. Trained athletes average about 1.8 off a 30 cm box. It climbs with plyometrics."));
      } else {
        // time to takeoff: from the first dip of the hips to leaving the floor; RSI-modified = jump height ÷ that time
        const tk = r.a, base = pct(range(0, Math.min(tk - 1, secs(0.3))).map((i) => hip(i)?.[1] ?? NaN), 0.5), low = argBy(range(Math.max(0, tk - secs(1.2)), tk), (i) => hip(i)?.[1] ?? NaN, "max");
        let on = low; if (on != null && Number.isFinite(base)) while (on > 0 && (hip(on - 1)?.[1] ?? Infinity) > base + 0.01 * bodyPx) on--;
        const ttt = on != null && on < tk ? r.tT - T[on] : null, rsim = ttt ? r.h / ttt : null;
        if (ttt) metrics.push(metric("ttt", "Time to takeoff", ttt, `${Math.round(ttt * 1000)} ms`, "Quicker is better", "info", "From the first dip to leaving the floor. A shorter time at the same height means a more explosive jump."));
        if (rsim) metrics.push(metric("rsimod", "Explosiveness (RSI-modified)", rsim, rsim.toFixed(2), "Track it over time", "info", "Jump height divided by time to takeoff, the force-plate labs' favorite explosiveness number. Compare it rep to rep and month to month."));
        const dip = low != null && Number.isFinite(base) ? ((hip(low)![1] - base) * scale) : null;
        if (dip != null) metrics.push(metric("dip", "How deep the dip goes", dip, `${Math.round(dip * 100)} cm`, "Comfortable depth", "info", "How far the hips drop before the jump. Too shallow and the legs can't push for long; too deep and it gets slow."));
        const w1 = at(tk, L.lWr), w2 = at(tk, L.rWr), s1 = mid(at(tk, L.lSh), at(tk, L.rSh));
        const arms = ok(w1) && ok(w2) && s1 ? (s1[1] - (w1[1] + w2[1]) / 2) / bodyPx : null;
        metrics.push(metric("arm-swing", "Arms swing up through takeoff", arms, arms != null ? (arms > 0 ? "Above the shoulders" : "Low") : "", "Hands above the shoulders as the feet leave", band(arms, 0, 2, -0.1, 2), "Swing the arms back as you dip and drive them up hard as you push. A full arm swing adds about 8–9 cm to a jump."));
      }
      const cv = COM.slice(r.a, r.b).filter((c): c is Pt => !!c), c0 = COM[Math.max(0, r.a - 1)];
      if (cv.length && c0) { const rise = (c0[1] - Math.min(...cv.map((c) => c[1]))) * scale; metrics.push(metric("com-rise", "Body center rise (check)", rise, `${Math.round(rise * 100)} cm`, "Close to the jump height", "info", "The rise of the center of mass, from the segment model and the player's height: a second, independent read of the jump. If it's far from the hang-time number, the camera angle or scale is off.")); }
      // one leg or two: on a single-leg jump the free foot stays well off the floor through the takeoff and landing
      const upFoot = (i: number, sd: "l" | "r") => { const y = footOf(i, sd); return Number.isFinite(y) && y < ground - 0.08 * bodyPx; };
      const probe = [Math.max(0, r.a - secs(0.1)), Math.min(n - 1, r.b + secs(0.1))];
      const leg: "L" | "R" | undefined = probe.every((i) => upFoot(i, "r") && !upFoot(i, "l")) ? "L" : probe.every((i) => upFoot(i, "l") && !upFoot(i, "r")) ? "R" : undefined;
      landingMetrics();
      if (leg) {
        for (let k = metrics.length - 1; k >= 0; k--) if (["two-feet", "asym", "stance", "landing-screen"].includes(metrics[k].id)) metrics.splice(k, 1);
        metrics.unshift({ ...metric("one-leg", "Single-leg jump", 1, leg === "L" ? "Left leg" : "Right leg", "Test both legs", "info", "Film the other leg the same way and save both: their progress shows the limb symmetry, the number physios use for return to play (90% or better)."), group: "Jump" });
      }
      test = { kind, leg, jumps: [{ t0: r.tT, t1: r.tL, h: r.h, contact: box ? metrics.find((m) => m.id === "gct")?.value ?? null : null, flags: [] }] };
    } else {
      // tuck jump assessment (Myer et al.): ten seconds of tuck jumps, scored on ten flaws. Video can see nine of them;
      // landing noise needs ears. Each flaw: 0 if it shows in fewer than two jumps, otherwise 1 (small) or 2 (large).
      const front = view === "front", stand = range(0, Math.max(1, jumps[0].a - 1));
      const thighLen = pct(stand.flatMap((i) => [[L.lHip, L.lKn], [L.rHip, L.rKn]].map(([a, b]) => { const p = at(i, a), q = at(i, b); return ok(p) && ok(q) ? Math.hypot(q[0] - p[0], q[1] - p[1]) : NaN; })), 0.6);
      const per = jumps.map((r, k) => {
        const pk = peakOf(r), ic = r.b, nx = jumps[k + 1], f: Record<string, number> = {};
        const hp = hip(pk), kl = at(pk, L.lKn), kr = at(pk, L.rKn);
        if (hp && ok(kl) && ok(kr) && Number.isFinite(thighLen)) {
          const drop = (Math.max(kl[1], kr[1]) - hp[1]) / thighLen; if (drop > 0.5) f.thighs = drop > 0.75 ? 2 : 1;
          if (front && Math.abs(kl[1] - kr[1]) / thighLen > 0.25) f.uneven = Math.abs(kl[1] - kr[1]) / thighLen > 0.45 ? 2 : 1;
        }
        const win = range(ic, Math.min(n - 1, ic + secs(0.15)));
        if (front) {
          const v = Math.max(-90, ...win.flatMap((i) => [fppa(i, "l"), fppa(i, "r")]).filter((x): x is number => x != null)); if (v > 10) f.valgus = v > 20 ? 2 : 1;
          const ls = at(ic, L.lSh), rs = at(ic, L.rSh), la = at(ic, L.lAn), ra = at(ic, L.rAn);
          if (ok(ls) && ok(rs) && ok(la) && ok(ra)) { const st = Math.abs(la[0] - ra[0]) / Math.max(1, Math.abs(ls[0] - rs[0])); if (st < 0.8 || st > 1.45) f.width = st < 0.6 || st > 1.7 ? 2 : 1; }
        } else { const la = at(ic, L.lAn), ra = at(ic, L.rAn); if (ok(la) && ok(ra)) { const d = Math.abs(la[0] - ra[0]) / bodyPx; if (d > 0.06) f.stagger = d > 0.12 ? 2 : 1; } }
        const gap = twoFeet(ic); if (gap != null && gap > 0.06) f.timing = gap > 0.12 ? 2 : 1;
        const c = nx ? nx.tT - r.tL : null; /* tucked feet leave the floor fast, so no edge correction here */ if (c != null && c > 0.35) f.pause = c > 0.6 ? 2 : 1;
        const x0 = hip(jumps[0].b)?.[0], x1 = hip(ic)?.[0]; if (x0 != null && x1 != null) { const d = Math.abs(x1 - x0) / bodyPx; if (d > 0.1) f.spot = d > 0.25 ? 2 : 1; }
        return { r, pk, f, contact: c };
      });
      per.forEach((p, k) => ph(`j${k + 1}`, `Jump ${k + 1}`, p.pk));
      const ITEMS: [string, string, string, boolean][] = [
        ["valgus", "Knees stay out on every landing", "Knees caving in on landing. Push the knees out over the toes; strengthen the hips (side planks, banded walks).", front],
        ["thighs", "Thighs reach level at the top", "Pull the knees up until the thighs are level with the floor at the top of each jump.", true],
        ["uneven", "Both thighs come up together", "One knee comes up higher than the other: the weaker side often lags. Drive both knees up evenly.", front],
        ["width", "Feet land shoulder width apart", "Land with the feet shoulder width apart every time; narrow landings let the knees cave.", front],
        ["stagger", "Feet land side by side", "One foot lands ahead of the other. Land with the feet even, side by side.", !front],
        ["timing", "Both feet land at the same time", "One foot lands first. Land on both feet at once so both legs share the load.", true],
        ["pause", "No pause between jumps", "Stops between jumps. Bounce straight back up: the jumps should be continuous.", true],
        ["spot", "Lands on the same spot", "Drifts across the floor. Land in the same footprint each time; mark a spot with tape.", true],
      ];
      let flagged = 0, total = 0;
      for (const [id, label, cue, seen] of ITEMS) {
        if (!seen) continue;
        const hits = per.filter((p) => p.f[id]), score = hits.length < 2 ? 0 : Math.round(hits.reduce((s, p) => s + p.f[id], 0) / hits.length);
        if (score) flagged++; total += score;
        metrics.push({ ...metric(`tj-${id}`, label, score, hits.length < 2 ? (hits.length ? "Once" : "Clean") : `${hits.length} of ${per.length} jumps${score === 2 ? ", large" : ""}`, "Every jump", score === 0 ? "good" : score === 1 ? "ok" : "work", cue), group: "Tuck jumps" });
      }
      // technique declining before the ten seconds are up: more flaws or lower jumps in the second half
      const half = Math.floor(per.length / 2), cnt = (ps: typeof per) => ps.reduce((s, p) => s + Object.keys(p.f).length, 0) / Math.max(1, ps.length), hgt = (ps: typeof per) => ps.reduce((s, p) => s + p.r.h, 0) / Math.max(1, ps.length);
      const worse = cnt(per.slice(half)) - cnt(per.slice(0, half)), lower = 1 - hgt(per.slice(half)) / Math.max(1e-6, hgt(per.slice(0, half)));
      const dec = per.length >= 4 && (worse >= 1 || lower > 0.15) ? (worse >= 2 || lower > 0.3 ? 2 : 1) : 0; if (dec) flagged++; total += dec;
      metrics.push({ ...metric("tj-decline", "Holds form to the end", dec, dec ? (lower > 0.15 ? `Jumps ${Math.round(lower * 100)}% lower by the end` : "More flaws by the end") : "Steady", "Same form start to finish", dec === 0 ? "good" : dec === 1 ? "ok" : "work", "Form falls apart with fatigue. Fatigue is when knees cave; build the endurance with shorter sets first, then go longer."), group: "Tuck jumps" });
      const items = ITEMS.filter((x) => x[3]).length + 1;
      metrics.unshift({ ...metric("tj-score", "Tuck jump assessment", flagged, `${flagged} of ${items} flaws`, "Fewer than 6 flaws", flagged <= 3 ? "good" : flagged <= 5 ? "ok" : "work", `Total ${total} of ${items * 2} on the modified 0–2 scale. Six or more flaws marks an athlete for landing technique training. From ${front ? "the front this checks knees, width and evenness; film the side too for foot placement" : "the side this checks foot placement; film the front too for knees caving in"}. Landing noise needs a listen: soft, quiet landings are the goal.`), group: "Tuck jumps" });
      const hs = per.map((p) => p.r.h), cs = per.map((p) => p.contact).filter((c): c is number => c != null);
      const dur = jumps[jumps.length - 1].tL - jumps[0].tT;
      metrics.push({ ...metric("tj-count", "Jumps", per.length, `${per.length} in ${dur.toFixed(1)} s`, "As many as possible in 10 s", "info", "Each jump is marked on the timeline; tap one to see it."), group: "Tuck jumps" });
      metrics.push({ ...metric("tj-height", "Average jump height", hs.reduce((a, b) => a + b, 0) / hs.length, `${inches(hs.reduce((a, b) => a + b, 0) / hs.length)} in`, "Steady through the set", "info", "From each jump's hang time."), group: "Tuck jumps" });
      if (cs.length) { const ca = cs.reduce((a, b) => a + b, 0) / cs.length, rsi = (hs.reduce((a, b) => a + b, 0) / hs.length) / ca; metrics.push({ ...metric("tj-rsi", "Reactive strength (RSI)", rsi, `${rsi.toFixed(2)} (${Math.round(ca * 1000)} ms on the floor)`, "Track it over time", "info", "Average jump height divided by average floor time between jumps: how springy the repeated jumps are."), group: "Tuck jumps" }); }
      const best = jumps.reduce((a, b) => (b.fl > a.fl ? b : a)); takeoff = best.a; landing = best.b; flight = best.fl; jump = best.h;
      test = { kind, jumps: per.map((p) => ({ t0: p.r.tT, t1: p.r.tL, h: p.r.h, contact: p.contact, flags: Object.keys(p.f) })) };
    }
  } else if (skill === "block" || (skill === "serve" && takeoff != null)) {
    if (takeoff == null) return { ...empty(skill === "block" ? "Didn't see a jump. Film the whole block, feet included, from the side or the front." : "Didn't see a jump. Keep the feet in frame through the takeoff and landing."), skill };
    // the plant: the deepest knee bend while both feet are down (a swinging leg bends deeper, but it isn't loading)
    const plant = argBy(range(takeoff - secs(0.6), takeoff - 1), (i) => (bothDown(i) ? knee(i) ?? NaN : NaN), "min") ?? argBy(range(takeoff - secs(0.6), takeoff - 1), (i) => knee(i) ?? NaN, "min");
    const peak = argBy(range(takeoff, landing! - 1), (i) => hip(i)?.[1] ?? NaN, "min");
    const contact = skill === "block" ? peak : argBy(range(takeoff, landing! - 1), (i) => wristY(i, hand), "min");
    ph("plant", skill === "block" ? "Load" : "Plant", plant); ph("takeoff", "Takeoff", takeoff); ph("peak", "Peak", peak);
    if (skill !== "block") ph("contact", "Contact", contact);
    ph("landing", "Landing", landing);
    jumpMetric();
    if ((skill as Skill) === "attack" && plant != null) {
      const p0 = plant - secs(0.45), a = hip(Math.max(0, p0)), b = hip(plant), v = a && b && plant > Math.max(0, p0) ? (Math.abs(b[0] - a[0]) * scale) / (T[plant] - T[Math.max(0, p0)]) : null;
      metrics.push(metric("approach", "Approach speed", v, `${v?.toFixed(1)} m/s`, "3.0–4.5 m/s", band(v, 3, 4.8, 2.3, 5.5), "Accelerate through the approach: slow first step, fast last two. Speed in the approach turns into height."));
    }
    // knee bend is a side-on angle: from the front it only reads true with the model's 3D points
    if (plant != null && (view !== "front" || !!F[plant].w)) {
      const k = knee(plant), kv = k != null ? Math.round(k) : null;
      metrics.push(metric("load", skill === "block" ? "Knee bend before the jump" : "Knee bend at the plant", kv, `${kv}°`, skill === "block" ? "100–140°" : "90–130°", skill === "block" ? band(kv, 100, 140, 90, 155) : band(kv, 90, 130, 80, 145), kv != null && kv > (skill === "block" ? 140 : 130) ? "Load deeper: sit into the plant so the legs can push. Too straight, and the jump comes from the back." : "A deep, quick load. Too deep and the takeoff slows down; aim for a fast bounce out of it."));
      if ((skill as Skill) === "attack") {
        const hp = hip(plant), w1 = at(plant, L.lWr), w2 = at(plant, L.rWr);
        const back = hp && ok(w1) && ok(w2) ? ((w1[0] - hp[0]) * dir < 0 ? 1 : 0) + ((w2[0] - hp[0]) * dir < 0 ? 1 : 0) : null;
        metrics.push(metric("arms-back", "Both arms back at the plant", back, back === 2 ? "Yes" : back === 1 ? "One arm" : "No", "Both arms behind the hips", back == null ? "info" : back === 2 ? "good" : back === 1 ? "ok" : "work", "Swing both arms back on the last step, then drive them up hard. A big arm swing adds several inches to the jump."));
      }
    }
    if (skill !== "block" && contact != null) {
      const el = angle(at(contact, S.sh), at(contact, S.el), at(contact, S.wr)), ev = el != null ? Math.round(el) : null;
      metrics.push(metric("reach", "Arm extension at contact", ev, `${ev}°`, "155° or more", band(ev, 155, 181, 140, 181), "Contact the ball with a long arm at the top of the reach; a bent elbow costs height and power."));
      const sh = at(contact, S.sh), wr = at(contact, S.wr), fwd = ok(sh) && ok(wr) ? ((wr[0] - sh[0]) * dir) / bodyPx : null;
      metrics.push(metric("in-front", "Contact in front of the shoulder", fwd, fwd != null ? (fwd >= 0 ? `${Math.round(fwd * heightM * 100)} cm in front` : `${Math.round(-fwd * heightM * 100)} cm behind`) : "", "A little in front", band(fwd, 0, 0.18, -0.04, 0.26), "Hit the ball in front of the hitting shoulder. Behind the head and the shot goes long; too far out front and it goes into the net."));
      const gr = ok(wr) ? (ground - wr[1]) * scale : null;
      metrics.push(metric("contact-height", "Contact height", gr, gr != null ? ftIn(gr) : "", "Higher every month", "info", `Height of the hand at contact, scaled from ${opt.heightM ? "the player's height" : "an average height (add theirs on the Team page for better numbers)"}.`));
      const cocked = argBy(range(takeoff, contact), (i) => { const s = at(i, S.sh), e = at(i, S.el); return ok(s) && ok(e) ? (s[1] - e[1]) / bodyPx : NaN; }, "max");
      const elev = cocked != null ? (() => { const s = at(cocked, S.sh), e = at(cocked, S.el); return ok(s) && ok(e) ? (s[1] - e[1]) / bodyPx : null; })() : null;
      metrics.push(metric("bow", "Elbow high on the draw back", elev, elev != null ? (elev >= 0 ? "Above the shoulder" : "Below the shoulder") : "", "Elbow at or above the shoulder", band(elev, 0, 1, -0.04, 1), "Bow and arrow: draw the hitting elbow back high, at ear level, before you swing. A low elbow means a slow, low arm."));
      const upAt = (i: number) => { const ow = at(i, S.owr), os = at(i, S.osh); return ok(ow) && ok(os) ? (os[1] - ow[1]) / bodyPx : NaN; };
      const ui = argBy(range(takeoff, contact), upAt, "max"), up = ui != null ? upAt(ui) : null;
      metrics.push(metric("lead-arm", "Off arm reaches up", up, up != null ? (up > 0 ? "Up" : "Down") : "", "Above the shoulder", band(up, 0, 2, -0.05, 2), "Reach the non-hitting arm up toward the ball, then pull it down as you swing. It aims you and speeds the arm."));
      const v = Math.max(...range(contact - secs(0.15), contact + secs(0.1)).map((i) => speedOf(S.wr, i)).filter(Number.isFinite));
      if (Number.isFinite(v)) metrics.push(metric("hand-speed", "Hand speed", v, `${v.toFixed(1)} m/s`, "Higher is a faster arm", "info", "An estimate; phone video blurs the fastest arms, so film in slow motion (120 or 240 fps) for the best number."));
    }
    if (skill === "block" && peak != null) {
      const w = mid(at(peak, L.lWr), at(peak, L.rWr)), no = at(peak, L.nose), up = w && ok(no) ? (no[1] - w[1]) / bodyPx : null;
      metrics.push(metric("hands-up", "Hands above the head at the top", up, up != null ? (up > 0.15 ? "High" : up > 0 ? "Just above" : "Low") : "", "Well above the head", band(up, 0.15, 2, 0.05, 2), "Press the hands up and over the net at the top of the jump, thumbs up, fingers spread."));
      if (view === "side") {
        const sh = mid(at(peak, L.lSh), at(peak, L.rSh)), face = ok(no) && sh ? Math.sign(no[0] - sh[0]) || 1 : 1, pen = w && sh ? ((w[0] - sh[0]) * face) / bodyPx : null;
        metrics.push(metric("press", "Hands press over the net", pen, pen != null ? (pen > 0 ? `${Math.round(pen * heightM * 100)} cm forward` : "Straight up or back") : "", "Forward of the shoulders", band(pen, 0.04, 1, 0, 1), "Reach the hands over to their side, not straight up, so the ball comes down on their side."));
      }
      const hands = at(takeoff, L.lWr), sh0 = at(takeoff, L.lSh), early = ok(hands) && ok(sh0) ? (sh0[1] - hands[1]) / bodyPx : null;
      metrics.push(metric("hands-early", "Hands up before the jump", early, early != null ? (early > -0.05 ? "Yes" : "No") : "", "At shoulder height or higher", band(early, -0.05, 2, -0.15, 2), "Keep the hands up in front at shoulder height as you move, so they're already there when you jump."));
      // ---- blocking from across the net (front view): the move along the net, the hands over it, square, no drift ----
      if (view === "front") {
        const NET = opt.net ?? 2.24, tk = takeoff, pl = plant ?? tk;
        const cxAt = (i: number) => COM[i]?.[0] ?? hip(i)?.[0] ?? null;
        const vxAt = (i: number) => { const a = cxAt(Math.max(0, i - 1)), b = cxAt(Math.min(n - 1, i + 1)); return a != null && b != null ? ((b - a) * scale) / (T[Math.min(n - 1, i + 1)] - T[Math.max(0, i - 1)]) : 0; };
        // the move: of the stretches where she travels along the net before takeoff, the one that covers the most ground
        // (the plant's exact frame is a poor anchor from the front, where the knee bend barely shows)
        let st = pl, mvEnd = pl, best = 0;
        for (let i = Math.max(1, tk - secs(1.6)); i <= tk; ) {
          if (Math.abs(vxAt(i)) <= 0.25) { i++; continue; }
          let e = i; while (e < tk && Math.abs(vxAt(e + 1)) > 0.25) e++;
          const a = cxAt(i), b = cxAt(e), d = a != null && b != null ? Math.abs(b - a) * scale : 0;
          if (d > best) { best = d; st = i; mvEnd = e; }
          i = e + 1;
        }
        const lat = best;
        if (lat > 0.4) {
          const top = Math.max(...range(st, mvEnd).map((i) => Math.abs(vxAt(i))));
          metrics.push({ ...metric("block-move", "Move along the net", lat, `${lat.toFixed(1)} m in ${(T[tk] - T[st]).toFixed(2)} s, top speed ${top.toFixed(1)} m/s`, "Quick, then square and up", "info", "From the first move to leaving the floor. Studies of blocking measure exactly this: how far, how fast, and how soon they're in the air."), group: "Footwork" });
          // a crossover: the trailing foot passes the lead foot (seen from the front, the ankles swap sides)
          let flips = 0, prev = 0; for (const i of range(st, mvEnd)) { const a = at(i, L.lAn), b = at(i, L.rAn); if (!ok(a) || !ok(b)) continue; const sg = Math.sign(a[0] - b[0]); if (prev && sg && sg !== prev) flips++; if (sg) prev = sg; }
          metrics.push({ ...metric("footwork", "Footwork", flips, flips ? "Crossover" : "Slide step", lat > 1.8 ? "Crossover for long moves" : "Slide or crossover", "info", flips ? "A crossover: the trailing foot crosses in front. It covers ground faster on long moves; make sure the hips and shoulders turn back square before the jump." : "A slide (step-close). Good for short moves; on a move of more than a couple of meters, a crossover gets there sooner."), group: "Footwork" });
        }
        // the fingertips above the floor: over the net at the top, and how soon
        const tipY = (i: number) => { const ys = [at(i, 19) ?? at(i, L.lWr), at(i, 20) ?? at(i, L.rWr)].filter(ok).map((p) => p[1]); return ys.length ? Math.min(...ys) : NaN; };
        const tipH = (i: number) => (ground - tipY(i)) * scale + 0.03;
        if (peak != null && Number.isFinite(tipH(peak))) {
          const over = tipH(peak) - NET;
          metrics.push({ ...metric("over-net", "Hands over the net", over, over >= 0 ? `${Math.round(over * 100)} cm over a ${NET.toFixed(2)} m net` : `${Math.round(-over * 100)} cm short of a ${NET.toFixed(2)} m net`, "Well over, to press across", band(over, 0.15, 9, 0, 9), over < 0 ? "The fingertips don't clear the net at the top. A deeper, quicker load and a full arm reach add height; so does getting there early enough to jump straight up." : "Fingertips over the tape at the top. The higher over, the more they can press across and take away the angle."), group: "Hands" });
          const first = range(Math.max(st, tk - secs(1)), peak).find((i) => tipH(i) >= NET);
          if (first != null) metrics.push({ ...metric("hands-time", "Time to hands over the net", T[first] - T[st], `${(T[first] - T[st]).toFixed(2)} s from the first move`, "As soon as possible", "info", "How long from the first move until both hands are above the net. Blocking research treats this as a key number: the hitter won't wait."), group: "Hands" });
        }
        // square to the net at takeoff: shoulders as wide to the camera as they get
        const shw = (i: number) => { const a = at(i, L.lSh), b = at(i, L.rSh); return ok(a) && ok(b) ? Math.abs(a[0] - b[0]) : NaN; };
        const wMax = pct(range(0, n - 1).map(shw), 0.9), sqr = shw(tk) / wMax;
        if (Number.isFinite(sqr)) metrics.push({ ...metric("square", "Square to the net at takeoff", sqr, sqr >= 0.88 ? "Square" : `Turned (${Math.round(sqr * 100)}% of square)`, "Shoulders and hips parallel to the net", band(sqr, 0.88, 2, 0.78, 2), "Turn the hips and shoulders back parallel to the net before the jump, so both hands go up over it and the block isn't angled out of bounds."), group: "Hands" });
        // drifting sideways in the air: into the hitter, the antenna or a teammate
        if (landing != null) { const a = cxAt(tk), b = cxAt(landing), d = a != null && b != null ? Math.abs(b - a) * scale : null;
          metrics.push({ ...metric("block-drift", "Jumps straight up", d, d != null ? `${Math.round(d * 100)} cm sideways in the air` : "", "Under 20 cm", band(d, 0, 0.2, 0, 0.35), "Stop the sideways momentum in the plant and jump straight up. Drifting carries the hands off the hitter and lands the blocker on a teammate or into the net, and the sideways landing loads the knee."), group: "Footwork" }); }
        // swing block or traditional: did the arms drop and swing up through the jump
        const swing = range(Math.max(0, pl - secs(0.35)), tk).some((i) => { const w = mid(at(i, L.lWr), at(i, L.rWr)), h = hip(i); return !!w && !!h && w[1] > h[1] - 0.05 * bodyPx; });
        metrics.push({ ...metric("block-style", "Arm action", swing ? 1 : 0, swing ? "Swing block" : "Hands up the whole way", "Either; the swing jumps higher", "info", swing ? "A swing block: the arms swing down and up through the jump. In one study it gave the most jump height and hand penetration of the techniques tested." : "Traditional: the hands stay up in front. Quick to the net; a swing block with running footwork jumped higher and pressed further in one study."), group: "Hands" });
        if (swing) { const k = metrics.findIndex((m) => m.id === "hands-early"); if (k >= 0) metrics.splice(k, 1); }
      }
    }
    landingMetrics();
  } else if (skill === "serve") {
    const contact = argBy(range(0, n - 1), (i) => wristY(i, hand), "min");
    ph("contact", "Contact", contact);
    if (contact != null) {
      const el = angle(at(contact, S.sh), at(contact, S.el), at(contact, S.wr)), ev = el != null ? Math.round(el) : null;
      metrics.push(metric("reach", "Arm extension at contact", ev, `${ev}°`, "150° or more", band(ev, 150, 181, 135, 181), "Reach up and contact high with a firm, long arm. A high contact gives the serve a better angle over the net."));
      const sh = at(contact, S.sh), wr = at(contact, S.wr), fwd = ok(sh) && ok(wr) ? ((wr[0] - sh[0]) * dir) / bodyPx : null;
      metrics.push(metric("in-front", "Contact in front of the shoulder", fwd, fwd != null ? (fwd >= 0 ? "In front" : "Behind") : "", "A little in front", band(fwd, 0, 0.2, -0.04, 0.3), "Toss in front of the hitting shoulder so you hit through the ball and your weight carries forward."));
      const a = hip(Math.max(0, contact - secs(0.5))), b = hip(contact), shift = a && b ? ((b[0] - a[0]) * dir) / bodyPx : null;
      metrics.push(metric("weight", "Weight moves forward", shift, shift != null ? `${Math.round(shift * heightM * 100)} cm` : "", "A step into the serve", band(shift, 0.08, 2, 0.03, 2), "Step into the serve and finish with your weight on the front foot; arm-only serves lose power and consistency."));
      const no = at(contact, L.nose), hg = ok(no) && ok(wr) ? (no[1] - wr[1]) / bodyPx : null;
      metrics.push(metric("high", "Contact above the head", hg, hg != null ? (hg > 0.2 ? "High" : "Low") : "", "Well above the head", band(hg, 0.2, 2, 0.12, 2), "Contact at full reach. If the toss is low you'll have to bend the elbow; toss a little higher and more in front."));
    }
  } else if (skill === "set") {
    // release: the hands at their highest as the arms finish; contact a tenth of a second before (the ball, when
    // tracked, says exactly when: opt.contactT)
    let top = argBy(range(0, n - 1), (i) => { const a = wristY(i, "L"), b = wristY(i, "R"); return (a + b) / 2; }, "min");
    let contact = top != null ? Math.max(0, top - secs(0.12)) : null;
    if (opt.contactT != null) { contact = argBy(range(0, n - 1), (i) => -Math.abs(T[i] - opt.contactT!), "max"); top = Math.min(n - 1, contact! + secs(0.1)); }
    ph("contact", "Contact", contact); ph("release", "Release", top);
    if (takeoff != null) { ph("takeoff", "Takeoff", takeoff); jumpMetric(); }
    if (contact != null) {
      const w = mid(at(contact, L.lWr), at(contact, L.rWr)), no = at(contact, L.nose), hg = w && ok(no) ? (no[1] - w[1]) / bodyPx : null;
      metrics.push(metric("forehead", "Hands above the forehead", hg, hg != null ? (hg > 0.04 ? "Yes" : "Low") : "", "Hands at the forehead or above", band(hg, 0.04, 2, -0.02, 2), "Get under the ball and take it at the forehead, so the hands can push it out the same way every time."));
      const a = angle(at(contact, L.lSh), at(contact, L.lEl), at(contact, L.lWr)), b = angle(at(contact, L.rSh), at(contact, L.rEl), at(contact, L.rWr)), d = a != null && b != null ? Math.round(Math.abs(a - b)) : null;
      metrics.push(metric("even", "Both arms even", d, `${d}° apart`, "Within 15°", band(d, 0, 15, 0, 30), "Push with both hands equally; one arm doing more work makes the set drift."));
      const kMin = Math.min(...range(contact - secs(0.6), contact).map(knee).filter((v): v is number => v != null)), kv = Number.isFinite(kMin) ? Math.round(kMin) : null;
      metrics.push(metric("legs", "Legs in the set", kv, `${kv}° knee bend`, "150° or less", band(kv, 0, 150, 0, 162), "Bend the knees and extend through the set; the legs give the distance so the hands can stay soft."));
      const h1 = hip(Math.max(0, contact - secs(0.2))), h2 = hip(Math.min(n - 1, top! + secs(0.05))), drift = h1 && h2 ? (Math.abs(h2[0] - h1[0]) * scale) : null;
      metrics.push(metric("still", "Stopped before the set", drift, drift != null ? `${Math.round(drift * 100)} cm of drift` : "", "Under 15 cm", band(drift, 0, 0.15, 0, 0.3), "Beat the ball to the spot and set from a stopped, balanced base."));
      const rel = top!;
      // the finish: elbows extend through the release (about 140° at contact to 150° at release in college setters)
      const elR = (i: number) => { const a = angle(at(i, L.lSh), at(i, L.lEl), at(i, L.lWr)), b = angle(at(i, L.rSh), at(i, L.rEl), at(i, L.rWr)); return a != null && b != null ? (a + b) / 2 : a ?? b; };
      const e1 = elR(Math.min(n - 1, rel + secs(0.03)));
      if (e1 != null) metrics.push(metric("finish", "Arms extend through the release", e1, `${Math.round(e1)}° at release`, "150° or more", band(e1, 150, 181, 138, 181), "Follow the ball with the hands and finish with the arms long, up and out toward the target. A short finish leaves the set short and low."));
      // legs, then arms: the knees start extending before the elbows (seen in skilled setters)
      // when each starts extending: the last moment it's still at (within 3° of) its deepest bend
      const win = range(Math.max(0, contact - secs(0.6)), rel), onset = (f: (i: number) => number | null) => { const v = win.map(f), lo = Math.min(...v.filter((x): x is number => x != null)); let k: number | null = null; v.forEach((x, j) => { if (x != null && x <= lo + 3) k = win[j]; }); return k; };
      const kMinI = onset(knee), eMinI = onset(elR);
      if (kMinI != null && eMinI != null && kMinI < rel - 1 && view === "side") { const lead = T[eMinI] - T[kMinI];
        metrics.push(metric("legs-first", "Legs start, then the arms", lead, lead >= 0 ? `Knees extend ${Math.round(lead * 1000)} ms before the elbows` : `Elbows push ${Math.round(-lead * 1000)} ms before the legs`, "Legs first", band(lead, 0, 9, -0.05, 9), "Start the push from the legs and let the arms finish it. Skilled setters' knees begin extending before the elbows; arms-first sets are short and get tired.")); }
      // disguise: the trunk shouldn't tip back to send a back set (or forward for a front set) before the ball's gone
      const t0 = trunkFwd(contact), t1 = trunkFwd(Math.min(n - 1, rel + secs(0.05)));
      if (t0 != null && t1 != null && view === "side") { const dt = t1 - t0;
        metrics.push(metric("disguise", "Same body for every set", Math.abs(dt), Math.abs(dt) < 4 ? "Body stays the same" : `Trunk tips ${dt < 0 ? "back" : "forward"} ${Math.round(Math.abs(dt))}°`, "Under 8° of tip", band(Math.abs(dt), 0, 8, 0, 15), "Keep the same body for front and back sets and let the hands and wrists send it. In a study of college setters the back set ended with the trunk tipped back about 15° past vertical: a blocker who sees that knows where the ball is going.")); }
      // jump set: in the air at contact, ideally near the top of the jump
      if (takeoff != null && landing != null && contact > takeoff && contact < landing) {
        const pk = argBy(range(takeoff, landing - 1), (i) => hip(i)?.[1] ?? NaN, "min"), off = pk != null ? T[contact] - T[pk] : null;
        if (off != null) metrics.push(metric("jump-set", "Jump set: contact near the top", Math.abs(off), Math.abs(off) < 0.06 ? "At the top" : `${Math.round(Math.abs(off) * 1000)} ms ${off < 0 ? "on the way up" : "on the way down"}`, "Within 60 ms of the top", band(Math.abs(off), 0, 0.06, 0, 0.12), "Time the jump so the ball arrives at the top: that's the highest, steadiest moment and the hardest set for the block to read. Jump setting speeds up the offense when the pass allows it."));
      }
    }
  } else {
    // pass: the moment the arms are straight and together, below the shoulders
    const shY = (i: number) => mid(at(i, L.lSh), at(i, L.rSh))?.[1] ?? NaN;
    const wd = (i: number) => { const a = at(i, L.lWr), b = at(i, L.rWr); return ok(a) && ok(b) ? Math.hypot(a[0] - b[0], a[1] - b[1]) / bodyPx : NaN; };
    // the arms' angle forward of hanging straight down (0° at the sides, 90° level out in front); side view only
    const flex = (i: number) => { const sh = mid(at(i, L.lSh), at(i, L.rSh)), w = mid(at(i, L.lWr), at(i, L.rWr)); return sh && w && view === "side" ? (Math.atan2((w[0] - sh[0]) * dir, w[1] - sh[1]) * 180) / Math.PI : null; };
    const cand = range(0, n - 1).filter((i) => { if (view === "side" && (flex(i) ?? 0) < 30) return false; const a = angle(at(i, L.lSh), at(i, L.lEl), at(i, L.lWr)), b = angle(at(i, L.rSh), at(i, L.rEl), at(i, L.rWr)); const w = mid(at(i, L.lWr), at(i, L.rWr)); const fl = angle(hip(i), mid(at(i, L.lSh), at(i, L.rSh)), w); return a != null && b != null && a > 135 && b > 135 && w != null && w[1] > shY(i) && fl != null && fl >= 30; });
    // contact: the first moment the platform is fully formed (the hands as close as they get), not a later frame of
    // the held finish
    const pool = cand.length ? cand : range(0, n - 1), wMin = Math.min(...pool.map(wd).filter(Number.isFinite));
    // side view: the platform is set when the arms stop rising; prefer a moment she's stopped too (the ball, when it's
    // tracked, says exactly when: opt.contactT)
    const held = (i: number) => { const a = flex(i), b = flex(Math.min(n - 1, i + 1)); return a != null && b != null && Math.abs(b - a) / Math.max(1e-3, T[Math.min(n - 1, i + 1)] - T[i]) < 45; };
    const still = (i: number) => { const v = speedOf("hip", i); return !Number.isFinite(v) || v < 0.5; };
    const byBall = opt.contactT != null ? argBy(range(0, n - 1), (i) => -Math.abs(T[i] - opt.contactT!), "max") : null;
    const contact = byBall ?? (view === "side" ? pool.find((i) => held(i) && still(i)) ?? pool.find(held) : null) ?? pool.find((i) => wd(i) <= wMin + 0.012) ?? argBy(pool, wd, "min");
    ph("contact", "Contact", contact);
    if (contact != null) {
      const a = angle(at(contact, L.lSh), at(contact, L.lEl), at(contact, L.lWr)), b = angle(at(contact, L.rSh), at(contact, L.rEl), at(contact, L.rWr)), e = a != null && b != null ? Math.round(Math.min(a, b)) : null;
      metrics.push(metric("platform", "Straight arms", e, `${e}°`, "160° or more", band(e, 160, 181, 145, 181), "Lock the elbows and squeeze the shoulders forward to make one flat platform."));
      const k = knee(contact), kv = k != null ? Math.round(k) : null;
      metrics.push(metric("low", "Knees bent", kv, `${kv}°`, "100–150°", band(kv, 95, 150, 85, 162), "Get low and stay low: bent knees, weight on the balls of the feet, and pass with the legs, not a swing of the arms."));
      const w = mid(at(contact, L.lWr), at(contact, L.rWr)), hp = hip(contact), sy = shY(contact), where = w && hp && Number.isFinite(sy) ? (w[1] - sy) / Math.max(1, hp[1] - sy) : null;
      metrics.push(metric("height", "Contact between waist and chest", where, where != null ? (where > 1.15 ? "Below the waist" : where < 0.35 ? "Too high" : "In the window") : "", "Waist to chest", band(where, 0.35, 1.15, 0.2, 1.35), "Play the ball out in front, between the waist and the chest. Above the shoulders it's a set or a dig, not a pass."));
      const v = speedOf("hip", contact);
      metrics.push(metric("feet", "Feet stopped at contact", Number.isFinite(v) ? v : null, `${v.toFixed(1)} m/s`, "Under 0.5 m/s", band(Number.isFinite(v) ? v : null, 0, 0.5, 0, 1), "Move first, then stop and pass. Passing on the run makes the ball go where the body is going."));
      // the arms' lift: hip–shoulder–hands angle. A pass is angled, not swung: little lift after contact.
      const f0 = flex(contact), after = range(contact, Math.min(n - 1, contact + secs(0.35))).map(flex).filter((x): x is number => x != null);
      if (f0 != null && after.length) { const rise = Math.max(...after) - f0;
        metrics.push(metric("swing", "Quiet arms, no swing", rise, rise < 10 ? "Held the angle" : `Arms lift ${Math.round(rise)}° after contact`, "Under 25° of lift", band(rise, -90, 25, -90, 45), "Let the ball rebound off a still platform angled at the target, and finish with the arms there. Swinging up adds speed you can't control: skilled passers send the ball up at a lower, more controlled angle.")); }
      // leaning into the ball: shoulders out over the knees
      const lean = trunkFwd(contact);
      if (lean != null && view === "side") metrics.push(metric("lean", "Leaning into the ball", lean, `${Math.round(lean)}° forward`, "15–50° forward", band(lean, 15, 50, 8, 60), "Shoulders out over the knees, weight forward on the balls of the feet. Upright passers get pushed back by a hard serve and the ball goes long."));
      // platform angle: the forearms' tilt below level, which sets where the ball goes
      if (view === "side") { const sh = mid(at(contact, L.lSh), at(contact, L.rSh)), w = mid(at(contact, L.lWr), at(contact, L.rWr));
        if (sh && w) { const tilt = (Math.atan2(w[1] - sh[1], Math.abs(w[0] - sh[0])) * 180) / Math.PI; metrics.push(metric("tilt", "Platform angle", tilt, `${Math.round(tilt)}° below level`, "Angled to send the ball up to the target", "info", "The forearms' angle at contact. Lower (more vertical) sends the ball higher; flatter sends it farther. Coaches teach angling the platform to the target before the ball arrives.")); } }
      // feet first, arms late: elite passers start the feet from the serve and the arms from the coming contact
      const feetGo = range(0, contact).find((i) => { const s2 = speedOf("hip", i); return Number.isFinite(s2) && s2 > 0.4; });
      const armsGo = range(0, contact).find((i) => (flex(i) ?? 0) > 25);
      if (feetGo != null && armsGo != null) { const lead = T[armsGo] - T[feetGo];
        metrics.push(metric("feet-first", "Feet first, then the arms", lead, lead >= 0 ? `Arms out ${Math.round(lead * 1000)} ms after the feet start` : `Arms out ${Math.round(-lead * 1000)} ms before the feet move`, "Move, then platform", band(lead, 0.1, 9, 0, 9), "Get the feet moving to the ball first and bring the arms together late, as you arrive. Running with the arms already out is slower and the platform wobbles. Elite passers time the feet to the serve and the arms to the contact.")); }
    }
  }
  phases.sort((a, b) => a.i - b.i);
  // the angles behind the numbers, to draw on the frame at each phase
  const marks: Mark[] = [];
  const mk = (phase: string, i: number | undefined, pts: [number, number, number]) => { if (i == null) return; const d = ang(i, pts[0], pts[1], pts[2]); if (d != null) marks.push({ phase, i, pts, deg: Math.round(d) }); };
  const kneeSide = (i: number): [number, number, number] => { const a = ang(i, L.lHip, L.lKn, L.lAn), b = ang(i, L.rHip, L.rKn, L.rAn); return a != null && (b == null || a <= b) ? [L.lHip, L.lKn, L.lAn] : [L.rHip, L.rKn, L.rAn]; };
  const pI = (id: string) => phases.find((x) => x.id === id)?.i;
  const elbow: [number, number, number] = [S.sh, S.el, S.wr];
  for (const id of ["plant"]) { const i = pI(id); if (i != null) mk(id, i, kneeSide(i)); }
  if (skill === "attack" || skill === "serve") mk("contact", pI("contact"), elbow);
  if (skill === "attack") { mk("draw", pI("draw"), elbow); mk("snap", pI("snap"), [S.el, S.wr, S.ix]); }
  if (skill === "set") { const i = pI("contact"); mk("contact", i, [L.lSh, L.lEl, L.lWr]); mk("contact", i, [L.rSh, L.rEl, L.rWr]); }
  if (skill === "pass") { const i = pI("contact"); if (i != null) { mk("contact", i, kneeSide(i)); mk("contact", i, hand === "L" ? [L.lSh, L.lEl, L.lWr] : [L.rSh, L.rEl, L.rWr]); } }
  if (landing != null) { const after = range(landing, landing + secs(0.35)), i = argBy(after, (x) => knee(x) ?? NaN, "min"); if (i != null) { mk("landing", i, kneeSide(i)); const lp = phases.find((x) => x.id === "landing"); if (lp) { lp.i = i; lp.t = T[i]; } } }
  const graded = metrics.filter((m) => m.status !== "info");
  const score = graded.length ? Math.round((100 * graded.reduce((s, m) => s + (m.status === "good" ? 1 : m.status === "ok" ? 0.55 : 0), 0)) / graded.length) : null;
  const cues = [...graded.filter((m) => m.status === "work"), ...graded.filter((m) => m.status === "ok")].slice(0, 3).map((m) => m.cue);
  const key = [L.lSh, L.rSh, L.lHip, L.rHip, L.lKn, L.rKn, L.lAn, L.rAn, S.el, S.wr];
  const qa = phases.length ? Math.max(0, phases[0].i - secs(0.3)) : 0, qb = phases.length ? Math.min(n - 1, phases[phases.length - 1].i) : n - 1;
  let clear = 0; for (let i = qa; i <= qb; i++) if (key.every((j) => ok(raw[i]?.k[j]))) clear++;
  const quality = clear / Math.max(1, qb - qa + 1);
  const hgt = (p: Pt | null) => (p ? +((ground - p[1]) * scale).toFixed(3) : null), r1 = (v: number | null) => (v == null ? null : Math.round(v * 10) / 10);
  const series = { t: T, knee: F.map((_, i) => r1(knee(i))), elbow: F.map((_, i) => r1(ang(i, S.sh, S.el, S.wr))), hip: F.map((_, i) => hgt(hip(i))), com: COM.map((c) => (c ? hgt(c) : null)), hand: F.map((_, i) => { const w = at(i, S.wr); return ok(w) ? hgt(w) : null; }) };
  return { ok: true, skill, view, phases, metrics, score, hand, jump, flight, scale, cues, marks, dir, bodyPx, style, ground, series, quality, viewAuto, com: COM, seq, test, steps, net: opt.net ?? 2.24 };
}
