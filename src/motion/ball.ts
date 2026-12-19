/** The ball: found in each frame by an object detector, followed with a simple flight model, then turned into the
 * numbers a radar gun and a coach's eye give: speed off the hand, launch angle, and for serves the toss (how high it
 * went above the contact point, and whether it was hit at the top or on the way down).
 *
 * A volleyball is about 21 cm across, so it doubles as a ruler: when the player's height isn't known, the ball sets
 * the scale. Everything here is in-plane (side view): a ball hit toward or away from the camera reads slower. */
import type { Analysis, Metric, PoseFrame, Pt } from "./mechanics";

/** A detection: center x, y and radius in video pixels, and the detector's confidence. */
export type Det = [number, number, number, number];
export interface BallPt { x: number; y: number; r: number; filled?: boolean }
export type Roi = [number, number, number, number];
export const BALL_M = 0.21;

const ok = (p: Pt | null | undefined): p is Pt => !!p && (p[2] ?? 1) >= 0.3;

/** The player's size in pixels in a frame (ankles to nose, which is about 87% of standing height). */
function bodyPxOf(fr: PoseFrame[]): number {
  const v = fr.map((f) => { const no = f.k[0], a = f.k[27], b = f.k[28]; const an = ok(a) && ok(b) ? Math.max(a[1], b[1]) : ok(a) ? a[1] : ok(b) ? b[1] : null; return ok(no) && an != null ? (an - no[1]) / 0.87 : NaN; }).filter(Number.isFinite).sort((x, y) => x - y);
  return v.length ? v[Math.floor(v.length * 0.75)] : 400;
}

/** Follows the ball through the clip. `detect` looks inside a box (x, y, w, h) and returns what it found there, in
 * full-picture pixels. With two recent sightings the next box is placed where the flight model says the ball will
 * be; otherwise it searches above and around the player's head and hands, where serves and sets happen. */
export async function trackBall(fr: PoseFrame[], detect: (t: number, roi: Roi) => Promise<Det[]>, opt: { heightM: number; w: number; h: number; onProgress?: (f: number) => void; stop?: () => boolean }): Promise<(BallPt | null)[]> {
  const B = bodyPxOf(fr), g = 9.81 * (B / opt.heightM), out: (BallPt | null)[] = new Array(fr.length).fill(null);
  const clampRoi = (cx: number, cy: number, s: number): Roi => { s = Math.min(s, opt.w, opt.h); return [Math.max(0, Math.min(opt.w - s, cx - s / 2)), Math.max(0, Math.min(opt.h - s, cy - s / 2)), s, s]; };
  let a: { t: number; p: BallPt } | null = null, b: { t: number; p: BallPt } | null = null;
  for (let i = 0; i < fr.length; i++) {
    if (opt.stop?.()) break;
    const t = fr[i].t, k = fr[i].k;
    let pred: [number, number] | null = null, speed = 0;
    if (a && b && t - b.t < 0.2) { const dt = t - b.t, vx = (b.p.x - a.p.x) / (b.t - a.t), vy = (b.p.y - a.p.y) / (b.t - a.t); pred = [b.p.x + vx * dt, b.p.y + vy * dt + 0.5 * g * dt * dt]; speed = Math.hypot(vx, vy) * dt; }
    else if (b && t - b.t < 0.2) pred = [b.p.x, b.p.y];
    let roi: Roi;
    if (pred) roi = clampRoi(pred[0], pred[1], Math.max(0.6 * B, speed * 4));
    else {
      const sh = [k[11], k[12]].filter(ok), no = k[0];
      const cx = sh.length ? sh.reduce((s, p) => s + p[0], 0) / sh.length : opt.w / 2, cy = ok(no) ? no[1] - 0.25 * B : opt.h / 3;
      roi = clampRoi(cx, cy, 1.3 * B);
    }
    const dets = (await detect(t, roi)).filter((d) => d[2] > 0.02 * B && d[2] < 0.12 * B);
    let best: Det | null = null;
    if (pred) { const gate = Math.max(0.25 * B, speed * 2.5); let bd = Infinity; for (const d of dets) { const dd = Math.hypot(d[0] - pred[0], d[1] - pred[1]); if (dd < gate && dd < bd) { bd = dd; best = d; } } }
    if (!best) for (const d of dets) if (d[3] >= 0.35 && (!best || d[3] > best[3])) best = d;
    if (best) { const p = { x: best[0], y: best[1], r: best[2] }; out[i] = p; a = b; b = { t, p }; }
    if (i % 3 === 0) { opt.onProgress?.(i / fr.length); await new Promise((r) => setTimeout(r, 0)); }
  }
  // short gaps (a blurred frame or two) are filled in along the flight
  for (let i = 1; i < out.length; i++) if (!out[i] && out[i - 1]) {
    let j = i; while (j < out.length && !out[j] && j - i < 3) j++;
    if (j < out.length && out[j]) { const p = out[i - 1]!, q = out[j]!; for (let m = i; m < j; m++) { const f = (fr[m].t - fr[i - 1].t) / (fr[j].t - fr[i - 1].t); out[m] = { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, r: (p.r + q.r) / 2, filled: true }; } }
    i = j;
  }
  opt.onProgress?.(1);
  return out;
}

export interface BallStats { contact: number | null; speed: number | null; angle: number | null; toss: number | null; drop: number | null; tossTime: number | null; scaleFromBall: boolean; metrics: Metric[] }

const m = (id: string, label: string, value: number | null, text: string, target: string, cue: string, status: Metric["status"] = "info"): Metric => ({ id, label, value, text: value == null ? "—" : text, target, status: value == null ? "info" : status, cue, group: "Ball" });

/** Speed, angle and toss from the followed ball, lined up with the body analysis. */
export function ballStats(track: (BallPt | null)[], fr: PoseFrame[], res: Analysis, heightKnown: boolean): BallStats {
  const T = fr.map((f) => f.t), n = fr.length, seen = track.filter((p): p is BallPt => !!p && !p.filled);
  const none: BallStats = { contact: null, speed: null, angle: null, toss: null, drop: null, tossTime: null, scaleFromBall: false, metrics: [] };
  if (seen.length < 4) return { ...none, metrics: [m("ball-seen", "Ball", null, "", "Ball in view", "The ball wasn't found in enough frames. Keep it in the picture, in good light, and film in slow motion if you can: a fast ball blurs into a streak.")] };
  // the scale: the player's height when we have it; otherwise the ball itself (21 cm across)
  const rs = seen.map((p) => p.r).sort((a, b) => a - b), dBall = 2 * rs[Math.floor(rs.length / 2)];
  const bodyScale = res.scale || 0, ballScale = BALL_M / dBall, useBall = !heightKnown || !bodyScale || Math.abs(ballScale / bodyScale - 1) > 0.6;
  const mpp = useBall ? ballScale : bodyScale, g = 9.81 / mpp;
  const wrI = res.hand === "L" ? 15 : 16;
  // contact: the frame near the hitting hand where the ball's velocity changes the most
  const vel = (i: number, j: number) => (track[i] && track[j] && j !== i ? [(track[j]!.x - track[i]!.x) / (T[j] - T[i]), (track[j]!.y - track[i]!.y) / (T[j] - T[i])] : null);
  const pc = res.phases.find((p) => p.id === "contact")?.t;
  let contact: number | null = null, bestJ = 0;
  for (let i = 2; i < n - 2; i++) {
    const p = track[i], pass = res.skill === "pass", w = fr[i].k[wrI], w2 = fr[i].k[wrI === 16 ? 15 : 16];
    if (!p || !ok(w) || (!pass && pc != null && Math.abs(T[i] - pc) > 0.3)) continue;
    const near = (q: Pt | null | undefined) => ok(q) && Math.hypot(p.x - q[0], p.y - q[1]) <= 0.45 / mpp;
    if (!near(w) && !(pass && near(w2))) continue; // the ball sits on the palm and fingers, a hand's length past the wrist
    const v0 = vel(i - 2, i) || vel(i - 1, i), v1 = vel(i, i + 2) || vel(i, i + 1);
    if (!v0 || !v1) continue;
    const j = Math.hypot(v1[0] - v0[0], v1[1] - v0[1]); if (j > bestJ) { bestJ = j; contact = i; }
  }
  if (contact == null) return { ...none, scaleFromBall: useBall, metrics: [m("ball-seen", "Ball", seen.length, `Seen in ${seen.length} frames`, "Contact in view", "The ball was found, but not at the hand at contact. Frame the shot so the ball and the hitting hand are both in view at contact.")] };
  // speed and launch angle: a straight line across, a gravity arc up and down, over the first tenth of a second or so
  const after: number[] = []; for (let i = contact + 1; i < n && T[i] - T[contact] <= 0.16; i++) if (track[i] && !track[i]!.filled) after.push(i);
  let speed: number | null = null, angle: number | null = null;
  if (after.length >= 2) {
    const ts = after.map((i) => T[i] - T[contact!]), xs = after.map((i) => track[i]!.x), ys = after.map((i, k) => track[i]!.y - 0.5 * g * ts[k] * ts[k]);
    const fit = (v: number[]) => { const mt = ts.reduce((a, b) => a + b, 0) / ts.length, mv = v.reduce((a, b) => a + b, 0) / v.length; let num = 0, den = 0; ts.forEach((t, k) => { num += (t - mt) * (v[k] - mv); den += (t - mt) ** 2; }); return den > 0 ? num / den : 0; };
    const vx = fit(xs), vy = fit(ys), dir = res.dir || Math.sign(vx) || 1;
    speed = Math.hypot(vx, vy) * mpp; angle = (Math.atan2(-vy, vx * dir) * 180) / Math.PI;
  }
  // the toss: the highest the ball went in the second and a half before contact, measured from where it was hit
  let toss: number | null = null, drop: number | null = null, tossTime: number | null = null;
  if (res.skill === "serve") {
    let pk = -1; for (let i = contact - 1; i >= 0 && T[contact] - T[i] <= 1.5; i--) if (track[i] && (pk < 0 || track[i]!.y < track[pk]!.y)) pk = i;
    if (pk >= 0 && pk < contact) { toss = (track[contact]!.y - track[pk]!.y) * mpp; tossTime = T[contact] - T[pk]; drop = toss; }
    else if (pk === contact) { toss = 0; tossTime = 0; drop = 0; }
  }
  const mph = (v: number) => Math.round(v * 2.237), kmh = (v: number) => Math.round(v * 3.6);
  const metrics: Metric[] = [];
  if (res.skill === "set") {
    if (speed != null) metrics.push(m("ball-speed", "Ball speed off the hands", speed, `${mph(speed)} mph (${kmh(speed)} km/h)`, "Matched to the set", "How fast the set leaves the hands: a quick set to the middle is faster and flatter, a high ball to the outside slower and higher."));
    if (angle != null) { const back = angle > 90, up = back ? 180 - angle : angle;
      metrics.push(m("launch", "Set angle", angle, `${back ? "Back set" : "Front set"}, ${Math.round(up)}° up`, "The same release for every set", "The angle the ball leaves the hands. Track it rep to rep: a steady angle for the same set means a steady setter.")); }
  } else if (res.skill === "pass") {
    if (speed != null) metrics.push(m("ball-speed", "Ball speed off the platform", speed, `${mph(speed)} mph (${kmh(speed)} km/h)`, "Soft and controlled", "How fast the pass leaves the arms. A good pass is soft: high enough for the setter to get under, not driven."));
    if (angle != null) metrics.push(m("launch", "Pass angle", angle, `${Math.round(angle)}° up`, "About 60–65° up", "The angle the pass leaves the platform. In a study of skilled and less-skilled passers, skilled passers sent the ball up at about 64°, less-skilled at about 72°: steeper passes come from swinging the arms or the platform facing the ceiling.", angle >= 55 && angle <= 70 ? "good" : angle >= 45 && angle <= 78 ? "ok" : "work"));
  } else {
  if (speed != null) metrics.push(m("ball-speed", "Ball speed off the hand", speed, `${mph(speed)} mph (${kmh(speed)} km/h)`, "Faster every month", "Measured across the picture from the ball's flight just after contact, like a radar gun from the side. A ball hit toward or away from the camera reads slower than it is, so film from the side."));
  if (angle != null) metrics.push(m("launch", "Launch angle", angle, angle >= 0 ? `${Math.round(angle)}° up` : `${Math.round(-angle)}° down`, res.skill === "serve" ? "Just over the net: a few degrees up" : "Down into the court", res.skill === "serve" ? "A float serve should leave nearly flat, just high enough to clear the net. Too steep up and it sits up for the passer; down and it finds the net." : "The angle the ball leaves the hand. A higher contact lets a hitter drive the ball down at a steeper angle."));
  }
  if (toss != null) metrics.push(m("toss", "Toss height above contact", toss, `${Math.round(toss * 100)} cm${tossTime ? `, ${(tossTime).toFixed(2)} s from the top to contact` : ""}`, "Low and the same every time", "How far above the contact point the toss went. A float toss is low and steady so the timing stays simple: the higher the toss, the faster the ball is falling when it's hit, and the harder it is to meet it in the same spot. Save serves and watch this number hold steady."));
  metrics.push(m("ball-scale", "Scale", useBall ? 1 : 0, useBall ? "Set from the ball (21 cm)" : "Set from their height, checked against the ball", "", useBall ? "No height was saved for them (or it didn't match), so the ball's own size set the scale." : "Their height set the scale; the ball's size agreed."));
  return { contact, speed, angle, toss, drop, tossTime, scaleFromBall: useBall, metrics };
}
