/** Motion lab: volleyball mechanics from a phone video, the way pitching apps break down a delivery. A pose model
 * (see pose.ts) gives 33 body points per frame; this file turns those into phases (approach, plant, takeoff, peak,
 * contact, landing) and coach-readable numbers with a target and a cue for each. Pure and unit tested.
 *
 * What's solid from one phone camera: jump height from flight time (h = g·t²/8, no scale needed), timing, and joint
 * angles in the camera's plane. Speeds and reach need a scale, taken from the player's height (default 1.70 m), so
 * they're estimates and labeled that way. Points use MediaPipe's landmark numbering, in pixels, y pointing down. */

export type Pt = [number, number, number?]; // x, y (pixels), visibility 0…1
export interface PoseFrame { t: number; k: (Pt | null)[] }
export type Skill = "attack" | "serve" | "block" | "set" | "pass";
export type View = "side" | "front";
export type Status = "good" | "ok" | "work" | "info";

export const SKILLS: [Skill, string][] = [["attack", "Attack"], ["serve", "Serve"], ["block", "Block"], ["set", "Set"], ["pass", "Pass"]];

export interface Metric { id: string; label: string; value: number | null; text: string; target: string; status: Status; cue: string }
export interface Phase { id: string; label: string; i: number; t: number }
/** An angle to draw on the frame: the joint (three landmarks, angle at the middle one) at a phase. */
export interface Mark { phase: string; i: number; pts: [number, number, number]; deg: number }
export interface Analysis {
  ok: boolean; reason?: string; skill: Skill; view: View; marks?: Mark[];
  phases: Phase[]; metrics: Metric[]; score: number | null;
  hand: "L" | "R"; jump: number | null; flight: number | null; scale: number; cues: string[];
}

/** MediaPipe pose landmark numbers. */
export const L = { nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32 };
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

export function analyze(raw: PoseFrame[], skill: Skill, opt: { heightM?: number | null; view?: View } = {}): Analysis {
  const view = opt.view || "side";
  const empty = (reason: string): Analysis => ({ ok: false, reason, skill, view, phases: [], metrics: [], score: null, hand: "R", jump: null, flight: null, scale: 0, cues: [] });
  if (raw.length < 8) return empty("The clip is too short. Film the whole rep, from a step before the approach to the landing.");
  const seen = raw.filter((f) => ok(f.k[L.lHip]) || ok(f.k[L.rHip])).length;
  if (seen / raw.length < 0.6) return empty("Couldn't see one player clearly enough. Film from the side with the whole body in frame and one player in view.");
  const F = clean(raw), n = F.length, T = F.map((f) => f.t), fps = (n - 1) / Math.max(1e-6, T[n - 1] - T[0]);
  const at = (i: number, j: number) => F[i].k[j];
  const hip = (i: number) => mid(at(i, L.lHip), at(i, L.rHip));
  const ank = (i: number) => mid(at(i, L.lAn), at(i, L.rAn));
  const foot = (i: number) => { let y = -Infinity; for (const j of [L.lAn, L.rAn, L.lHeel, L.rHeel, L.lToe, L.rToe]) { const p = at(i, j); if (ok(p)) y = Math.max(y, p[1]); } return Number.isFinite(y) ? y : NaN; };
  const footOf = (i: number, side: "l" | "r") => { let y = -Infinity; for (const j of side === "l" ? [L.lAn, L.lHeel, L.lToe] : [L.rAn, L.rHeel, L.rToe]) { const p = at(i, j); if (ok(p)) y = Math.max(y, p[1]); } return Number.isFinite(y) ? y : NaN; };
  const knee = (i: number) => { const a = angle(at(i, L.lHip), at(i, L.lKn), at(i, L.lAn)), b = angle(at(i, L.rHip), at(i, L.rKn), at(i, L.rAn)); return a != null && b != null ? Math.min(a, b) : a ?? b; };

  // scale: nose to ankles is about 87% of standing height
  const tall = pct(F.map((f, i) => { const a = at(i, L.nose), b = ank(i); return ok(a) && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : NaN; }), 0.85);
  if (!Number.isFinite(tall) || tall < 20) return empty("The player is too small in the frame. Get closer so the body fills most of the picture.");
  const bodyPx = tall / 0.87, heightM = opt.heightM && opt.heightM > 1.2 ? opt.heightM : 1.7, scale = heightM / bodyPx;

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
  const S = hand === "L" ? { sh: L.lSh, el: L.lEl, wr: L.lWr, osh: L.rSh, owr: L.rWr } : { sh: L.rSh, el: L.rEl, wr: L.rWr, osh: L.lSh, owr: L.lWr };

  // travel direction (approach) from hip movement over the clip
  const h0 = hip(0), hN = hip(takeoff ?? n - 1), dir = h0 && hN && Math.abs(hN[0] - h0[0]) > 0.05 * bodyPx ? Math.sign(hN[0] - h0[0]) : (() => { const no = at(0, L.nose), sh = mid(at(0, L.lSh), at(0, L.rSh)); return ok(no) && sh ? Math.sign(no[0] - sh[0]) || 1 : 1; })();
  const speedOf = (j: number | "hip", i: number) => { const a = i > 0 ? i - 1 : i, b = i < n - 1 ? i + 1 : i; const p = j === "hip" ? hip(a) : at(a, j), q = j === "hip" ? hip(b) : at(b, j); return ok(p) && ok(q) && b > a ? (Math.hypot(q[0] - p[0], q[1] - p[1]) * scale) / (T[b] - T[a]) : NaN; };

  const phases: Phase[] = [], metrics: Metric[] = [];
  const ph = (id: string, label: string, i: number | null) => { if (i != null) phases.push({ id, label, i, t: T[i] }); };
  const landingMetrics = () => {
    if (landing == null) return;
    const after = range(landing, landing + secs(0.35)), kMin = Math.min(...after.map(knee).filter((v): v is number => v != null));
    const kv = Number.isFinite(kMin) ? Math.round(kMin) : null;
    metrics.push(metric("land-knee", "Landing knee bend", kv, `${kv}°`, "140° or less", kv == null ? "info" : kv <= 140 ? "good" : kv <= 155 ? "ok" : "work", "Land soft: hips back and knees bent, so the legs take the landing, not the knees and back."));
    const lv = 0.6 * thr, landT = (s: "l" | "r") => { const ys = F.map((_, i) => footOf(i, s)); for (let i = Math.max(1, takeoff! + 1); i < n; i++) if (Number.isFinite(ys[i]) && ys[i] >= ground - lv && i >= landing! - 2) return T[i]; return null; };
    const a = landT("l"), b = landT("r"), gap = a != null && b != null ? Math.abs(a - b) : null;
    metrics.push(metric("two-feet", "Both feet land together", gap, gap != null ? (gap <= 0.04 ? "Together" : `${Math.round(gap * 1000)} ms apart`) : "", "Within 60 ms", gap == null ? "info" : gap <= 0.06 ? "good" : gap <= 0.12 ? "ok" : "work", "Land on two feet at once; landing on one leg is a common way ankles and knees get hurt."));
    if (view === "front") {
      const i = argBy(after, (k) => knee(k) ?? NaN, "min") ?? landing;
      const kn = [at(i, L.lKn), at(i, L.rKn)], an = [at(i, L.lAn), at(i, L.rAn)];
      const r = ok(kn[0]) && ok(kn[1]) && ok(an[0]) && ok(an[1]) ? Math.abs(kn[0][0] - kn[1][0]) / Math.max(1, Math.abs(an[0][0] - an[1][0])) : null;
      metrics.push(metric("valgus", "Knees over toes on landing", r, r != null ? `${Math.round(r * 100)}% of foot width` : "", "Knees at least as wide as the feet", r == null ? "info" : r >= 0.9 ? "good" : r >= 0.75 ? "ok" : "work", "Push the knees out over the toes when you land; knees caving in is the pattern tied to ACL injuries."));
    }
  };
  const jumpMetric = () => metrics.push(metric("jump", "Jump height", jump, `${inches(jump || 0)} in`, "Track it over time", "info", "From hang time, so it's accurate without any calibration. Compare it rep to rep and month to month."));

  if (skill === "attack" || skill === "block" || (skill === "serve" && takeoff != null)) {
    if (takeoff == null) return { ...empty(skill === "block" ? "Didn't see a jump. Film the whole block, feet included, from the side or the front." : "Didn't see a jump. Keep the feet in frame through the takeoff and landing."), skill };
    const plant = argBy(range(takeoff - secs(0.6), takeoff - 1), (i) => knee(i) ?? NaN, "min");
    const peak = argBy(range(takeoff, landing! - 1), (i) => hip(i)?.[1] ?? NaN, "min");
    const contact = skill === "block" ? peak : argBy(range(takeoff, landing! - 1), (i) => wristY(i, hand), "min");
    ph("plant", skill === "block" ? "Load" : "Plant", plant); ph("takeoff", "Takeoff", takeoff); ph("peak", "Peak", peak);
    if (skill !== "block") ph("contact", "Contact", contact);
    ph("landing", "Landing", landing);
    jumpMetric();
    if (skill === "attack" && plant != null) {
      const p0 = plant - secs(0.45), a = hip(Math.max(0, p0)), b = hip(plant), v = a && b && plant > Math.max(0, p0) ? (Math.abs(b[0] - a[0]) * scale) / (T[plant] - T[Math.max(0, p0)]) : null;
      metrics.push(metric("approach", "Approach speed", v, `${v?.toFixed(1)} m/s`, "3.0–4.5 m/s", band(v, 3, 4.8, 2.3, 5.5), "Accelerate through the approach: slow first step, fast last two. Speed in the approach turns into height."));
    }
    if (plant != null) {
      const k = knee(plant), kv = k != null ? Math.round(k) : null;
      metrics.push(metric("load", skill === "block" ? "Knee bend before the jump" : "Knee bend at the plant", kv, `${kv}°`, skill === "block" ? "100–140°" : "90–130°", skill === "block" ? band(kv, 100, 140, 90, 155) : band(kv, 90, 130, 80, 145), kv != null && kv > (skill === "block" ? 140 : 130) ? "Load deeper: sit into the plant so the legs can push. Too straight, and the jump comes from the back." : "A deep, quick load. Too deep and the takeoff slows down; aim for a fast bounce out of it."));
      if (skill === "attack") {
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
  const mk = (phase: string, i: number | undefined, pts: [number, number, number]) => { if (i == null) return; const d = angle(at(i, pts[0]), at(i, pts[1]), at(i, pts[2])); if (d != null) marks.push({ phase, i, pts, deg: Math.round(d) }); };
  const kneeSide = (i: number): [number, number, number] => { const a = angle(at(i, L.lHip), at(i, L.lKn), at(i, L.lAn)), b = angle(at(i, L.rHip), at(i, L.rKn), at(i, L.rAn)); return a != null && (b == null || a <= b) ? [L.lHip, L.lKn, L.lAn] : [L.rHip, L.rKn, L.rAn]; };
  const pI = (id: string) => phases.find((x) => x.id === id)?.i;
  const elbow: [number, number, number] = [S.sh, S.el, S.wr];
  for (const id of ["plant"]) { const i = pI(id); if (i != null) mk(id, i, kneeSide(i)); }
  if (skill === "attack" || skill === "serve") mk("contact", pI("contact"), elbow);
  if (skill === "set") { const i = pI("contact"); mk("contact", i, [L.lSh, L.lEl, L.lWr]); mk("contact", i, [L.rSh, L.rEl, L.rWr]); }
  if (skill === "pass") { const i = pI("contact"); if (i != null) { mk("contact", i, kneeSide(i)); mk("contact", i, hand === "L" ? [L.lSh, L.lEl, L.lWr] : [L.rSh, L.rEl, L.rWr]); } }
  if (landing != null) { const after = range(landing, landing + secs(0.35)), i = argBy(after, (x) => knee(x) ?? NaN, "min"); if (i != null) { mk("landing", i, kneeSide(i)); const lp = phases.find((x) => x.id === "landing"); if (lp) { lp.i = i; lp.t = T[i]; } } }
  const graded = metrics.filter((m) => m.status !== "info");
  const score = graded.length ? Math.round((100 * graded.reduce((s, m) => s + (m.status === "good" ? 1 : m.status === "ok" ? 0.55 : 0), 0)) / graded.length) : null;
  const cues = [...graded.filter((m) => m.status === "work"), ...graded.filter((m) => m.status === "ok")].slice(0, 3).map((m) => m.cue);
  return { ok: true, skill, view, phases, metrics, score, hand, jump, flight, scale, cues, marks };
}
