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
export type Skill = "attack" | "serve" | "block" | "set" | "pass";
export type View = "side" | "front";
export type Status = "good" | "ok" | "work" | "info";

export const SKILLS: [Skill, string][] = [["attack", "Attack"], ["serve", "Serve"], ["block", "Block"], ["set", "Set"], ["pass", "Pass"]];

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
  ground?: number; series?: { t: number[]; knee: (number | null)[]; elbow: (number | null)[]; hip: (number | null)[]; hand: (number | null)[] };
  phases: Phase[]; metrics: Metric[]; score: number | null;
  hand: "L" | "R"; jump: number | null; flight: number | null; scale: number; cues: string[];
}

/** MediaPipe pose landmark numbers. */
export const L = { nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lIx: 19, rIx: 20, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32 };
/** Bones to draw, as landmark pairs. */
export const BONES: [number, number][] = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32]];
export const G = 9.81;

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

export const inches = (m: number) => Math.round(m * 39.37);
const ftIn = (m: number) => { const i = inches(m); return `${Math.floor(i / 12)}′${i % 12}″`; };
const metric = (id: string, label: string, value: number | null, text: string, target: string, status: Status, cue: string): Metric => ({ id, label, value, text: value == null ? "—" : text, target, status: value == null ? "info" : status, cue });
/** good inside [g0,g1], ok inside [o0,o1], otherwise work. */
const band = (v: number | null, g0: number, g1: number, o0: number, o1: number): Status => (v == null ? "info" : v >= g0 && v <= g1 ? "good" : v >= o0 && v <= o1 ? "ok" : "work");

export function analyze(raw: PoseFrame[], skill: Skill, opt: { heightM?: number | null; view?: View | "auto" } = {}): Analysis {
  const viewAuto = opt.view !== "side" && opt.view !== "front";
  let view: View = opt.view === "front" ? "front" : "side";
  const empty = (reason: string): Analysis => ({ ok: false, reason, skill, view, phases: [], metrics: [], score: null, hand: "R", jump: null, flight: null, scale: 0, cues: [] });
  if (raw.length < 8) return empty("The clip is too short. Film the whole rep, from a step before the approach to the landing.");
  const seen = raw.filter((f) => ok(f.k[L.lHip]) || ok(f.k[L.rHip])).length;
  if (seen / raw.length < 0.6) return empty("Couldn't see one player clearly enough. Film from the side with the whole body in frame and one player in view.");
  // clean the raw tracks first: swaps, glitches, gaps, then a zero-lag Butterworth (see filter.ts)
  const rawTall = pct(raw.map((f) => { const a = f.k[L.nose], b = mid(f.k[L.lAn], f.k[L.rAn]); return ok(a) && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : NaN; }), 0.85);
  const F = refine(raw, Number.isFinite(rawTall) ? rawTall / 0.87 : 500), n = F.length, T = F.map((f) => f.t), fps = (n - 1) / Math.max(1e-6, T[n - 1] - T[0]);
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
  const jump = flight != null ? (G * flight * flight) / 8 : null;

  const inFlight = (i: number) => takeoff != null && i >= takeoff && i < landing!;
  const range = (a: number, b: number) => { const out: number[] = []; for (let i = Math.max(0, a); i <= Math.min(n - 1, b); i++) out.push(i); return out; };
  const argBy = (is: number[], f: (i: number) => number, mode: "min" | "max") => { let bi = -1, bv = mode === "min" ? Infinity : -Infinity; for (const i of is) { const v = f(i); if (!Number.isFinite(v)) continue; if (mode === "min" ? v < bv : v > bv) { bv = v; bi = i; } } return bi < 0 ? null : bi; };
  const secs = (s: number) => Math.max(1, Math.round(s * fps));

  // which hand hits or sets: the one that gets highest
  const wristY = (i: number, s: "L" | "R") => { const p = at(i, s === "L" ? L.lWr : L.rWr); return ok(p) ? p[1] : NaN; };
  const span = takeoff != null ? range(takeoff, landing!) : range(0, n - 1);
  const minL = Math.min(...span.map((i) => wristY(i, "L")).filter(Number.isFinite)), minR = Math.min(...span.map((i) => wristY(i, "R")).filter(Number.isFinite));
  const hand: "L" | "R" = minL < minR ? "L" : "R";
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
      metrics.push(metric("valgus-ic", "Knees over the feet as she lands", vi, vi != null ? (vi > 2 ? `Caving in ${vi}°` : "Over the feet") : "", "Under 8° in", band(vi, -90, 8, -90, 13), "Knees should land straight over the middle of the feet. Knees falling inward is the movement most tied to ACL tears in volleyball players."));
      metrics.push(metric("valgus", "Knees stay out as she sinks", vm, vm != null ? (vm > 2 ? `Caving in up to ${vm}°` : "Stay out") : "", "Under 10° in", band(vm, -90, 10, -90, 15), "Push the knees out over the toes all the way down. Strong hips (side planks, banded walks) fix this more than reminders do."));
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
    const plant = argBy(range(takeoff - secs(0.6), takeoff - 1), (i) => knee(i) ?? NaN, "min");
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
      add("Approach", metric("extend", "Full extension at takeoff", ktv, `${ktv}°`, "160° or straighter", band(ktv, 160, 181, 150, 181), "Push all the way through the floor: ankles, knees and hips straight as you leave the ground."));
    }
    if (contact != null) {
      // arm swing: both arms up, the draw (elbow high and back, hand by the ear), off arm up, elbow leads the hand
      const iu = Math.min(contact, takeoff + secs(0.12)), up2 = [L.lWr, L.rWr].filter((w) => { const p = at(iu, w), sh = at(iu, w === L.lWr ? L.lSh : L.rSh); return ok(p) && ok(sh) && p[1] < sh[1]; }).length;
      add("Arm swing", metric("arms-up", "Both arms drive up together", up2, up2 === 2 ? "Both" : up2 === 1 ? "One" : "Neither", "Both above the shoulders just after takeoff", up2 === 2 ? "good" : up2 === 1 ? "ok" : "work", "Throw both arms up hard together as you leave the floor; arms that lag behind cost inches."));
      if (draw != null) {
        const ev = elUp(draw);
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
      const lead = iE != null && iW != null ? T[iW] - T[iE] : null;
      add("Arm swing", metric("whip", "Elbow leads, hand follows", lead, lead != null ? (lead > 0.005 ? `Elbow ${Math.round(lead * 1000)} ms first` : lead < -0.005 ? "Hand first" : "Together") : "", "Elbow peaks before the hand", band(lead, 0.012, 1, 0, 1), "Lead with the elbow, then let the forearm and hand whip through. Arm-only swings (hand first) are slower and harder on the shoulder."));
      const hv = Math.max(...range(contact - secs(0.15), contact + secs(0.1)).map((i) => speedOf(S.wr, i)).filter(Number.isFinite));
      if (Number.isFinite(hv)) add("Arm swing", metric("hand-speed", "Hand speed", hv, `${hv.toFixed(1)} m/s`, "Higher is a faster arm", "info", "An estimate; phone video blurs the fastest arms, so film in slow motion (120 or 240 fps) for the best number."));
      // contact: long arm, high, in front, at the top of the jump; then the snap and follow-through
      const ev2 = elbowAt(contact), evv = ev2 != null ? Math.round(ev2) : null;
      add("Contact", metric("reach", "Arm extension at contact", evv, `${evv}°`, "155° or more", band(evv, 155, 181, 140, 181), "Contact with a long arm at the top of the reach; a bent elbow costs height and power."));
      const no = at(contact, L.nose), wr = at(contact, S.wr), sh = at(contact, S.sh), hi = ok(no) && ok(wr) ? (no[1] - wr[1]) / bodyPx : null;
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
      add("Contact", metric("contact-height", "Contact height", gr, gr != null ? ftIn(gr) : "", "Higher every month", "info", `Height of the hand at contact, scaled from ${opt.heightM ? "the player's height" : "an average height (add hers on the Team page for better numbers)"}.`));
      // which of the five arm swings the world's best use is this
      const sw = range(takeoff, contact), minEl = Math.min(...sw.map((i) => elbowAt(i) ?? 999)), maxBack = Math.max(...sw.map(elBack).filter(Number.isFinite), -1);
      const circ = sw.some((i) => { const w = at(i, S.wr), s0 = at(i, S.sh); return i > takeoff + secs(0.05) && ok(w) && ok(s0) && w[1] > s0[1] + 0.05 * bodyPx && (w[0] - s0[0]) * dir < 0; });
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
    landingMetrics();
    for (const m of metrics) if (!m.group) m.group = "Landing";
    const t0 = hip(takeoff), t1 = hip(landing!), drift = t0 && t1 ? Math.abs(t1[0] - t0[0]) * scale : null;
    add("Landing", metric("drift", "Lands near where she took off", drift, `${Math.round((drift || 0) * 100)} cm forward`, "Under 60 cm", band(drift, 0, 0.6, 0, 1), "Jump up, not forward. Floating into the net is a violation and lands you on the blocker's feet."));
  } else if (skill === "block" || (skill === "serve" && takeoff != null)) {
    if (takeoff == null) return { ...empty(skill === "block" ? "Didn't see a jump. Film the whole block, feet included, from the side or the front." : "Didn't see a jump. Keep the feet in frame through the takeoff and landing."), skill };
    const plant = argBy(range(takeoff - secs(0.6), takeoff - 1), (i) => knee(i) ?? NaN, "min");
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
      metrics.push(metric("contact-height", "Contact height", gr, gr != null ? ftIn(gr) : "", "Higher every month", "info", `Height of the hand at contact, scaled from ${opt.heightM ? "the player's height" : "an average height (add hers on the Team page for better numbers)"}.`));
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
    const top = argBy(range(0, n - 1), (i) => { const a = wristY(i, "L"), b = wristY(i, "R"); return (a + b) / 2; }, "min");
    const contact = top != null ? Math.max(0, top - secs(0.12)) : null;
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
    }
  } else {
    // pass: the moment the arms are straight and together, below the shoulders
    const shY = (i: number) => mid(at(i, L.lSh), at(i, L.rSh))?.[1] ?? NaN;
    const wd = (i: number) => { const a = at(i, L.lWr), b = at(i, L.rWr); return ok(a) && ok(b) ? Math.hypot(a[0] - b[0], a[1] - b[1]) / bodyPx : NaN; };
    const cand = range(0, n - 1).filter((i) => { const a = angle(at(i, L.lSh), at(i, L.lEl), at(i, L.lWr)), b = angle(at(i, L.rSh), at(i, L.rEl), at(i, L.rWr)); const w = mid(at(i, L.lWr), at(i, L.rWr)); const fl = angle(hip(i), mid(at(i, L.lSh), at(i, L.rSh)), w); return a != null && b != null && a > 135 && b > 135 && w != null && w[1] > shY(i) && fl != null && fl >= 30; });
    const contact = argBy(cand.length ? cand : range(0, n - 1), wd, "min");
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
  const series = { t: T, knee: F.map((_, i) => r1(knee(i))), elbow: F.map((_, i) => r1(ang(i, S.sh, S.el, S.wr))), hip: F.map((_, i) => hgt(hip(i))), hand: F.map((_, i) => { const w = at(i, S.wr); return ok(w) ? hgt(w) : null; }) };
  return { ok: true, skill, view, phases, metrics, score, hand, jump, flight, scale, cues, marks, dir, bodyPx, style, ground, series, quality, viewAuto };
}
