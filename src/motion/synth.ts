/** Synthetic athletes for tests and the demo: a side-view skeleton doing a spike approach and jump, or a pass,
 * built from a few keyframes with real limb lengths (knees solved from hip and ankle), so the analysis can be
 * checked against known answers (hang time, knee bend, approach speed). Pixels, y down, MediaPipe numbering. */
import type { PoseFrame, Pt } from "./mechanics";

const B = 600, GROUND = 900, THIGH = 0.245 * B, SHIN = 0.245 * B, UP = 0.17 * B, FORE = 0.16 * B;
export const SYNTH = { bodyPx: B / 0.87 * 0.87, heightM: 1.7, ground: GROUND };
const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
const ease = (f: number) => f * f * (3 - 2 * f);

function knee(h: [number, number], a: [number, number], dir: number): [number, number] {
  const dx = a[0] - h[0], dy = a[1] - h[1], d = Math.min(Math.hypot(dx, dy), THIGH + SHIN - 0.01);
  const th = Math.acos(Math.max(-1, Math.min(1, (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d)))), base = Math.atan2(dy, dx);
  const c1: [number, number] = [h[0] + THIGH * Math.cos(base + th), h[1] + THIGH * Math.sin(base + th)], c2: [number, number] = [h[0] + THIGH * Math.cos(base - th), h[1] + THIGH * Math.sin(base - th)];
  return (c1[0] - h[0]) * dir > (c2[0] - h[0]) * dir ? c1 : c2;
}
/** Arm from the shoulder with the upper arm and forearm pointing at the given angles (radians, 0 = forward, -π/2 = up). */
function arm(s: [number, number], a1: number, a2: number, dir: number): [[number, number], [number, number]] {
  const e: [number, number] = [s[0] + UP * Math.cos(a1) * dir, s[1] + UP * Math.sin(a1)];
  return [e, [e[0] + FORE * Math.cos(a2) * dir, e[1] + FORE * Math.sin(a2)]];
}

interface Key { hx: number; hy: number; feetY: number; stride: number; r: [number, number]; l: [number, number]; /** feet ahead of the hips, in body heights */ fa?: number; /** hitting wrist bend */ rh?: number; /** trunk lean, degrees forward */ tr?: number; /** toes pointed down, in body heights */ toe?: number; /** where each foot really is on the approach steps: [left, right] ankle x, and how high it's lifted */ fx?: [number, number]; fy?: [number, number] }
function pose(k: Key, dir: number): (Pt | null)[] {
  const out: (Pt | null)[] = Array.from({ length: 33 }, () => null);
  const tr = ((k.tr ?? 6) * Math.PI) / 180;
  const h: [number, number] = [k.hx, k.hy], sh: [number, number] = [k.hx + Math.sin(tr) * 0.29 * B * dir, k.hy - Math.cos(tr) * 0.29 * B];
  const P = (i: number, p: [number, number]) => { out[i] = [p[0], p[1], 0.95]; };
  P(0, [k.hx + (Math.sin(tr) * 0.38 + 0.03) * B * dir, k.hy - Math.cos(tr) * 0.38 * B]);
  P(11, sh); P(12, [sh[0] + 2, sh[1]]); P(23, h); P(24, [h[0] + 2, h[1]]);
  const [le, lw] = arm(sh, k.l[0], k.l[1], dir), [re, rw] = arm([sh[0] + 2, sh[1]], k.r[0], k.r[1], dir);
  P(13, le); P(15, lw); P(14, re); P(16, rw);
  // index fingers: along the forearm, the hitting hand bent by the wrist (the snap)
  const HAND = 0.08 * B, hand = (e: [number, number], w: [number, number], bend: number): [number, number] => { const a = Math.atan2(w[1] - e[1], (w[0] - e[0]) * dir) + bend; return [w[0] + HAND * Math.cos(a) * dir, w[1] + HAND * Math.sin(a)]; };
  P(19, hand(le, lw, 0)); P(20, hand(re, rw, k.rh || 0));
  for (const [s, an, kn, he, to] of [[-1, 27, 25, 29, 31], [1, 28, 26, 30, 32]] as const) {
    const fi = s < 0 ? 0 : 1, a: [number, number] = k.fx ? [k.fx[fi], k.feetY - 0.03 * B - (k.fy?.[fi] || 0)] : [k.hx + (s * k.stride + (k.fa || 0) * B) * dir, k.feetY - 0.03 * B], kk = knee(h, a, dir);
    const td = k.toe || 0;
    P(kn, kk); P(an, a); P(he, [a[0] - 0.04 * B * dir, a[1] + 0.02 * B - td * 0.5]); P(to, [a[0] + 0.06 * B * dir, a[1] + 0.03 * B + td]);
  }
  return out;
}

const STAND = GROUND - 0.03 * B - 0.49 * B; // hip height standing tall
const DOWN: [number, number] = [Math.PI / 2 - 0.15, Math.PI / 2 - 0.1], BACK: [number, number] = [Math.PI - 0.5, Math.PI - 0.3];

/** A spike: approach at `speed` m/s, plant, then `flight` seconds in the air, contacting at the top, landing soft. */
/** Smooth keyframes: [time, ...values], eased between keys. */
function keyed(keys: number[][], t: number): number[] {
  if (t <= keys[0][0]) return keys[0].slice(1);
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const a = keys[i - 1], b = keys[i], f = ease((t - a[0]) / (b[0] - a[0] || 1)); return a.slice(1).map((v, j) => lerp(v, b[j + 1], f)); }
  return keys[keys.length - 1].slice(1);
}

/** The model spike, the way coaches teach it: an accelerating approach, heels plant ahead of the hips with both arms
 * swung back low, both arms whip up as the legs straighten, the hitting elbow draws back high (bow and arrow) while
 * the off arm reaches for the ball, the elbow leads, contact at full reach in front at the top of the jump, the wrist
 * snaps over the ball, the arm follows through down, and she lands soft on both feet near where she took off. */
export type Flaw = "no-arms-back" | "low-elbow" | "straight-arm" | "circular" | "no-snap" | "hand-first" | "stiff-landing" | "short-step";
export function synthAttack(opt: { fps?: number; flight?: number; speed?: number; dir?: 1 | -1; flaw?: Flaw | Flaw[] } = {}): PoseFrame[] {
  const fps = opt.fps || 60, flight = opt.flight ?? 0.6, speed = opt.speed ?? 3.6, dir = opt.dir ?? 1, mpp = 1.7 / B;
  const tPlant = 1.0, tTake = tPlant + 0.16, tLand = tTake + flight, tEnd = tLand + 0.6, vx = speed / mpp;
  const v0 = (9.81 * flight) / 2 / mpp, g = 9.81 / mpp, F = (f: number) => tTake + f * flight, tC = F(0.5);
  // hitting arm: [t, upper arm, forearm, wrist bend] in radians (0 forward, -π/2 up, π/2 down, ±π back)
  const R: number[][] = [[0, 1.42, 1.47, 0], [tPlant - 0.4, 1.42, 1.47, 0], [tPlant + 0.04, Math.PI - 0.35, Math.PI - 0.25, 0], [tTake, -1.25, -1.35, 0],
    [F(0.3), -Math.PI + 0.35, -1.25, 0.2], [F(0.43), -2.0, -2.7, -0.3], [tC, -1.42, -1.38, 0], [tC + 0.07, -1.05, -0.75, 1.1], [tC + 0.3, 0.9, 1.25, 0.6], [tLand + 0.3, 1.42, 1.47, 0]];
  const fls = ([] as (Flaw | undefined)[]).concat(opt.flaw);
  for (const fl of fls) {
  if (fl === "no-arms-back") { R[2] = [tPlant + 0.04, 1.3, 1.4, 0]; }
  if (fl === "low-elbow") { R[4] = [F(0.3), -Math.PI - 0.45, -1.6, 0.2]; }
  if (fl === "straight-arm") { R[4] = [F(0.3), -Math.PI + 0.3, -Math.PI + 0.3, 0]; R[5] = [F(0.43), -2.2, -2.2, 0]; }
  if (fl === "circular") { R[3] = [tTake, 1.2, 1.3, 0]; R[4] = [F(0.25), Math.PI - 0.2, 2.2, 0]; R[5] = [F(0.42), Math.PI + 1.2, Math.PI + 0.4, 0]; R[6] = [tC, Math.PI * 2 - 1.42, Math.PI * 2 - 1.38, 0]; }
  if (fl === "no-snap") { R[7] = [tC + 0.07, -1.05, -0.75, 0]; R[8] = [tC + 0.3, 0.9, 1.25, 0]; }
  if (fl === "hand-first") { R[5] = [F(0.43), -2.9, -1.3, 0]; }
  }
  // proximal to distal: the upper arm comes through first while the forearm lags, then the elbow whips straight
  if (!fls.some((f) => f === "hand-first" || f === "straight-arm" || f === "circular")) { R.push([F(0.465), -1.6, -2.45, -0.3]); R.sort((a, b) => a[0] - b[0]); }
  const fl = fls.includes("no-arms-back") ? "no-arms-back" : undefined;
  const Lk = [[0, 1.42, 1.47], [tPlant - 0.4, 1.42, 1.47], fl === "no-arms-back" ? [tPlant + 0.04, 1.3, 1.4] : [tPlant + 0.04, Math.PI - 0.35, Math.PI - 0.25], [tTake, -1.25, -1.35], [F(0.3), -1.35, -1.45], [tC - 0.06, -1.3, -1.4], [tC, 0.3, 0.7], [tC + 0.3, 1.42, 1.47]];
  // trunk: leaning into the run, upright off the floor, arched back on the draw, folding forward through contact
  const TR = [[0, 10], [tPlant, 16], [tTake, 4], [F(0.3), -10], [F(0.4), -9], [F(0.47), 6], [tC, 10], [tC + 0.1, 22], [tLand, 16], [tLand + 0.3, 30]];
  const out: PoseFrame[] = [];
  let x = 200;
  // the footwork: a 4-step approach (right, left, right, left for a right-hander). The left foot's step into the
  // right is the long orientation step; the left closes beside the right at the plant. Feet sit still on the floor
  // while they're down and swing forward in an arc between.
  const Hx = (t: number) => 200 + dir * vx * (0.6 * t + (0.3 * t * t) / tPlant), plantX = Hx(tPlant) + dir * 0.18 * B;
  const T1 = tPlant - 0.245, T2 = tPlant - 0.08, T0 = T1 - 0.27;
  const stances: [number, number, number][][] = [
    [[-1, 0.3, Hx(0) - dir * 0.03 * B], [T1, T1 + 0.1, Hx(T1) + dir * (fls.includes("short-step") ? 0.31 : 0.06) * B], [tPlant, 9, plantX]],
    [[-1, 0.2, Hx(0) + dir * 0.03 * B], [T0, T0 + 0.14, Hx(T0) + dir * 0.06 * B], [T2, 9, plantX + dir * 0.01 * B]],
  ];
  const footAt = (fi: number, t: number): [number, number] => {
    const st = stances[fi];
    for (let j = 0; j < st.length; j++) { if (t >= st[j][0] && t <= st[j][1]) return [st[j][2], 0]; if (j + 1 < st.length && t > st[j][1] && t < st[j + 1][0]) { const f = (t - st[j][1]) / (st[j + 1][0] - st[j][1]); return [lerp(st[j][2], st[j + 1][2], ease(f)), Math.sin(Math.PI * f) * 0.07 * B]; } }
    return [st[st.length - 1][2], 0];
  };
  for (let i = 0; i * (1 / fps) <= tEnd; i++) {
    const t = i / fps, dt = 1 / fps, [ru, rf, rh] = keyed(R, t), [lu, lf] = keyed(Lk, t), [tr] = keyed(TR, t);
    let k: Key;
    if (t < tPlant) {
      const f = t / tPlant; x += dir * vx * dt * (0.6 + 0.6 * f); // speeding up into the plant
      const fa = 0.18 * ease(Math.max(0, (f - 0.75) / 0.25)); // heels reach out ahead of the hips on the last step
      const lf0 = footAt(0, t), rf0 = footAt(1, t);
      k = { hx: x, hy: STAND + 0.1 * B * ease(f), feetY: GROUND, stride: 0.12 * B * Math.sin(t * 9) * (1 - fa * 5), fa, r: [ru, rf], l: [lu, lf], rh, tr, fx: [lf0[0], rf0[0]], fy: [lf0[1], rf0[1]] };
    } else if (t < tTake) {
      const f = (t - tPlant) / (tTake - tPlant); x += dir * vx * dt * 0.3;
      k = { hx: x, hy: lerp(STAND + 0.15 * B, STAND - 0.02 * B, ease(f)), feetY: GROUND, stride: 0.06 * B, fa: lerp(0.18, 0, ease(f)), r: [ru, rf], l: [lu, lf], rh, tr };
    } else if (t < tLand) {
      const s = t - tTake, rise = v0 * s - (g * s * s) / 2, ff = s / flight; x += dir * vx * dt * 0.15;
      const reach = fls.includes("stiff-landing") ? 0 : ease(Math.max(0, (ff - 0.65) / 0.35)); // reaching for the floor: knees and hips bend, toes point
      k = { hx: x, hy: STAND - 0.02 * B - rise + reach * 0.1 * B, feetY: GROUND - rise - 0.01 * B, stride: 0.04 * B, r: [ru, rf], l: [lu, lf], rh, tr, toe: reach * 0.03 * B };
    } else {
      const f = Math.min(1, (t - tLand) / 0.25);
      const stiff = fls.includes("stiff-landing");
      k = { hx: x, hy: stiff ? STAND - 0.02 * B + 0.03 * B * f : STAND + 0.08 * B + 0.19 * B * Math.sin(Math.min(1, f) * Math.PI / 2) * (t - tLand < 0.45 ? 1 : 0.6), feetY: GROUND, stride: 0.1 * B, r: [ru, rf], l: [lu, lf], rh, tr: stiff ? 0 : tr, toe: stiff ? 0 : Math.max(0, 1 - f * 3) * 0.03 * B };
    }
    out.push({ t, k: pose(k, dir) });
  }
  return out;
}

/** A forearm pass: shuffle in, stop, low with straight arms together at the waist. */
export function synthPass(opt: { fps?: number; tall?: boolean; swing?: boolean; armsFirst?: boolean; upright?: boolean } = {}): PoseFrame[] {
  // shuffle to the ball (0–0.8 s), stop, platform out (arms 0.8–1.2 s), contact at 1.2 s, hold the finish.
  // Flaws: a swing (the arms keep lifting after contact), arms out before the feet move, standing tall, upright.
  const fps = opt.fps || 30, out: PoseFrame[] = [];
  let x = 300;
  for (let i = 0; i * (1 / fps) <= 2; i++) {
    const t = i / fps; if (t >= 0.25 && t < 0.8) x += (1.5 / (1.7 / B)) / fps / 0.55 * 0.8;
    const a0 = opt.armsFirst ? 0.0 : 0.8, f = Math.min(1, Math.max(0, (t - a0) / (opt.armsFirst ? 0.3 : 0.4))), low = opt.tall ? 0.02 : 0.11;
    let ang = lerp(DOWN[0], 0.85, f);
    if (opt.swing && t > 1.25) ang = lerp(0.85, -0.15, Math.min(1, (t - 1.25) / 0.3));
    const arms: [number, number] = [ang, ang];
    out.push({ t, k: pose({ hx: x, hy: STAND + low * B, feetY: GROUND, stride: 0.14 * B, r: arms, l: arms, tr: opt.upright ? 3 : 28 }, 1) });
  }
  return out;
}
export const PASS_CONTACT = 1.2;

/** A jump landing filmed from the front, for the knee and trunk checks: she drops in from the air, lands, and sinks
 * into the landing. Flaws: knees caving in, a narrow or wide stance, the trunk leaning to one side, a stiff landing. */
export function synthFrontLanding(opt: { fps?: number; valgus?: boolean; stance?: "narrow" | "wide"; lean?: boolean; stiff?: boolean } = {}): PoseFrame[] {
  const fps = opt.fps || 60, out: PoseFrame[] = [], cx = 800, tUp = 0.25, tLand = 0.75, sw = 0.12 * B;
  const foot = opt.stance === "narrow" ? 0.05 * B : opt.stance === "wide" ? 0.2 * B : 0.11 * B;
  for (let i = 0; i * (1 / fps) <= 1.4; i++) {
    const t = i / fps, k: (Pt | null)[] = Array.from({ length: 33 }, () => null);
    const air = t >= tUp && t < tLand, s = t < tLand ? 0 : Math.min(1, (t - tLand) / 0.3), sink = ease(s) * (opt.stiff ? 0.03 : 0.16) * B;
    const f = (t - tUp) / (tLand - tUp), lift = air ? 4 * 0.25 * B * f * (1 - f) : 0, hy = STAND - lift + sink, ay = GROUND - 0.03 * B - lift;
    const lean = opt.lean ? 0.07 * B * (t < tLand ? 0.3 : 1) : 0;
    const P = (j: number, x: number, y: number) => { k[j] = [x, y, 0.95]; };
    P(0, cx + lean * 1.2, hy - 0.38 * B); P(11, cx - sw + lean, hy - 0.29 * B); P(12, cx + sw + lean, hy - 0.29 * B);
    // a blocker: hands up at the shoulders before the jump, pressed over the head in the air, down to the hips after
    const up = t < tUp ? 0.5 : air ? 1 : Math.max(0, 1 - s * 1.4), ey = hy - 0.14 * B - up * 0.3 * B, wy = hy - up * 0.62 * B;
    P(13, cx - sw - 0.03 * B + lean, ey); P(14, cx + sw + 0.03 * B + lean, ey); P(15, cx - sw + lean, wy); P(16, cx + sw + lean, wy);
    for (const side of [-1, 1]) {
      const hx = cx + side * 0.09 * B, ax = cx + side * foot, kxStraight = (hx + ax) / 2, cave = opt.valgus ? ease(s) * 0.045 * B : 0;
      const ky = (hy + ay) / 2 - sink * 0.2;
      P(side < 0 ? 23 : 24, hx, hy); P(side < 0 ? 25 : 26, kxStraight - side * cave, ky); P(side < 0 ? 27 : 28, ax, ay);
      P(side < 0 ? 29 : 30, ax, ay + 0.02 * B); P(side < 0 ? 31 : 32, ax + side * 0.02 * B, ay + 0.03 * B);
    }
    out.push({ t, k });
  }
  return out;
}

/** A front-on jump test: a countermovement jump, a drop jump off a 30 cm box, or ten seconds of tuck jumps. Heights
 * and hang times agree (h = g·t²/8 at 1.7 m tall), so jump height, contact time and RSI have known answers.
 * Flaws: knees caving on the landings, thighs short of parallel, a pause between tucks, drifting off the spot. */
export function synthJumps(opt: { kind: "cmj" | "drop" | "tuck"; oneLeg?: "l" | "r"; fps?: number; valgus?: boolean; lowTuck?: boolean; pause?: boolean; drift?: boolean; n?: number; contact?: number; flight?: number } = { kind: "cmj" }): PoseFrame[] {
  const fps = opt.fps || 60, PXM = B / 1.7, cx = 800, sw = 0.12 * B, foot = 0.11 * B, thigh = 0.245 * B, out: PoseFrame[] = [];
  const box = opt.kind === "drop" ? 0.3 * PXM : 0, g = 9.81 * PXM;
  // a timeline of segments: what the hips and feet are doing
  type Seg = { t0: number; t1: number; kind: "stand" | "dip" | "fly" | "fall" | "ground" | "settle"; lift?: number; x0?: number; x1?: number };
  const segs: Seg[] = []; let t = 0;
  const flight = opt.flight || (opt.kind === "tuck" ? 0.52 : 0.5), contact = opt.contact || (opt.kind === "drop" ? 0.2 : 0.22);
  if (opt.kind === "cmj") { segs.push({ t0: 0, t1: 0.4, kind: "stand" }, { t0: 0.4, t1: 0.8, kind: "dip" }); t = 0.8; segs.push({ t0: t, t1: t + flight, kind: "fly" }); t += flight; }
  else if (opt.kind === "drop") { const fall = Math.sqrt((2 * box) / g); segs.push({ t0: 0, t1: 0.35, kind: "stand" }, { t0: 0.35, t1: 0.35 + fall, kind: "fall" }); t = 0.35 + fall; segs.push({ t0: t, t1: t + contact, kind: "ground" }); t += contact; segs.push({ t0: t, t1: t + flight, kind: "fly" }); t += flight; }
  else { segs.push({ t0: 0, t1: 0.3, kind: "stand" }, { t0: 0.3, t1: 0.55, kind: "dip" }); t = 0.55; const n = opt.n || 10;
    for (let j = 0; j < n; j++) { const x0 = opt.drift ? j * 0.05 * B : 0; segs.push({ t0: t, t1: t + flight, kind: "fly", x0, x1: x0 }); t += flight; if (j < n - 1) { const c = opt.pause && j % 2 === 1 ? 0.55 : contact; segs.push({ t0: t, t1: t + c, kind: "ground", x0 }); t += c; } } }
  segs.push({ t0: t, t1: t + 0.6, kind: "settle" }); const end = t + 0.6;
  let landN = 0;
  for (let i = 0; i * (1 / fps) <= end; i++) {
    const tt = i / fps, sg = segs.find((s) => tt >= s.t0 && tt < s.t1) || segs[segs.length - 1], f = (tt - sg.t0) / (sg.t1 - sg.t0);
    let lift = 0, sink = 0, cave = 0, tuck = 0, up = 0.2, xo = sg.x0 || 0, footUp = 0;
    const fly = sg.kind === "fly";
    const jumpIdx = segs.filter((s) => s.kind === "fly" && s.t0 <= tt).length;
    if (sg.kind === "stand") { footUp = box; lift = box; }
    else if (sg.kind === "dip") { sink = Math.sin(Math.PI * f) * 0.14 * B; up = 0.2 - 0.5 * Math.sin(Math.PI * f) + 0.9 * f; }
    else if (sg.kind === "fall") { const d = 0.5 * g * (tt - sg.t0) ** 2; lift = box - d; footUp = lift; up = 0.6; }
    else if (fly) { const tf = sg.t1 - sg.t0, s0 = tt - sg.t0; lift = (g * tf / 2) * s0 - 0.5 * g * s0 * s0; footUp = lift; up = 1; tuck = opt.kind === "tuck" ? Math.sin(Math.PI * f) * (opt.lowTuck ? 0.45 : 1) : 0; }
    else if (sg.kind === "ground") { sink = Math.sin(Math.PI * f) * 0.1 * B; up = 0.4; if (opt.valgus) cave = Math.sin(Math.PI * f) * 0.045 * B; landN++; }
    else { const s = Math.min(1, f / 0.5); sink = (s < 1 ? Math.sin(Math.PI * s / 2) : 1) * 0.14 * B * (1 - Math.max(0, f - 0.6)); if (opt.valgus) cave = Math.min(1, f * 3) * 0.045 * B; up = 0.3; }
    const hy = STAND - lift + sink, ay = GROUND - 0.03 * B - footUp, k: (Pt | null)[] = Array.from({ length: 33 }, () => null);
    const P = (j: number, x: number, y: number) => { k[j] = [x, y, 0.95]; }, X = cx + xo;
    P(0, X, hy - 0.38 * B); P(11, X - sw, hy - 0.29 * B); P(12, X + sw, hy - 0.29 * B);
    const ey = hy - 0.14 * B - up * 0.3 * B, wy = hy - up * 0.62 * B;
    P(13, X - sw - 0.03 * B, ey); P(14, X + sw + 0.03 * B, ey); P(15, X - sw, wy); P(16, X + sw, wy); P(19, X - sw, wy - 0.05 * B); P(20, X + sw, wy - 0.05 * B);
    for (const side of [-1, 1]) {
      const hx = X + side * 0.09 * B, ax = X + side * foot;
      // tucked: the knee comes up toward hip height and the shin hangs under it
      const ky = tuck > 0 ? hy + thigh * (1 - 0.95 * tuck) : (hy + ay) / 2 - sink * 0.2, kx = (hx + ax) / 2 - side * cave;
      let ayy = tuck > 0 ? Math.min(ay, ky + 0.245 * B) : ay;
      // a single-leg jump: the other foot is held up behind, knee bent, the whole time
      const held = opt.oneLeg && (side < 0) !== (opt.oneLeg === "l");
      if (held) ayy = ay - 0.16 * B;
      P(side < 0 ? 23 : 24, hx, hy); P(side < 0 ? 25 : 26, kx, held ? ky - 0.04 * B : ky); P(side < 0 ? 27 : 28, ax, ayy);
      P(side < 0 ? 29 : 30, ax, ayy + 0.02 * B); P(side < 0 ? 31 : 32, ax + side * 0.02 * B, ayy + 0.03 * B);
    }
    void jumpIdx; void landN;
    out.push({ t: tt, k });
  }
  return out;
}

/** A standing float serve from the side: a step forward, the toss hand lifts and releases, the hitting elbow draws
 * back high, contact at full reach a little in front, then follow-through. `contactT` is when the hand meets the ball. */
export function synthServe(opt: { fps?: number } = {}): PoseFrame[] {
  const fps = opt.fps || 60, dir = 1, out: PoseFrame[] = [], tC = 1.15, end = 2.0;
  // hitting arm and toss arm: [t, upper arm, forearm] (0 forward, -π/2 up, π/2 down, ±π back)
  const R = [[0, 1.42, 1.47], [0.5, 1.3, 1.0], [0.9, -2.55, -1.0], [tC - 0.05, -1.55, -1.5], [tC, -1.38, -1.36], [tC + 0.15, -0.3, 0.1], [end, 1.3, 1.4]];
  const Lk = [[0, 0.9, 0.2], [0.45, 0.6, -0.2], [0.72, -1.5, -1.55], [0.95, -1.45, -1.45], [1.3, 1.2, 1.3], [end, 1.42, 1.47]];
  const H = (t: number) => 600 + dir * 0.28 / (1.7 / B) * ease(Math.min(1, Math.max(0, (t - 0.3) / 0.9)));
  for (let i = 0; i * (1 / fps) <= end; i++) {
    const t = i / fps, [ru, rf] = keyed(R, t), [lu, lf] = keyed(Lk, t);
    // the left foot steps forward 0.3–0.6 s; the right stays put
    const step = ease(Math.min(1, Math.max(0, (t - 0.3) / 0.3))), lift = Math.sin(Math.PI * step) * 0.04 * B;
    const k: Key = { hx: H(t), hy: STAND + 0.02 * B, feetY: GROUND, stride: 0, r: [ru, rf], l: [lu, lf], tr: 8, fx: [600 + dir * (0.05 + 0.3 * step) * B, 600 - dir * 0.1 * B], fy: [lift, 0] };
    out.push({ t, k: pose(k, dir) });
  }
  return out;
}
export const SERVE_CONTACT = 1.15;

/** The ball for a synthetic rep, frame by frame: [x, y, radius] in pixels or null when it's out of the picture.
 *  serve: held in the toss hand, released, a low toss peaking `toss` m above contact, hit at `speed` m/s, `angle`° up.
 *  spike: a set arcing in from behind the hitter, met at the hand at contact, driven down at `speed`, `angle`°. */
export function synthBall(fr: PoseFrame[], opt: { kind: "serve" | "spike" | "pass" | "set"; contactT?: number; speed?: number; angle?: number; toss?: number; w?: number; h?: number; dir?: number }): ([number, number, number] | null)[] {
  const PXM = B / 1.7, g = 9.81 * PXM, r = 0.105 * PXM, dir = opt.dir ?? 1, W = opt.w ?? 3200, Hh = opt.h ?? 1100;
  // contact: given, or when the hitting hand is highest
  let ci = 0; if (opt.contactT != null) { while (ci + 1 < fr.length && fr[ci + 1].t <= opt.contactT + 1e-6) ci++; } else fr.forEach((f, i) => { if (f.k[20] && fr[ci].k[20] && f.k[20]![1] < fr[ci].k[20]![1]) ci = i; });
  const tc = fr[ci].t, hand = fr[ci].k[20]!, wl = fr[ci].k[15], wr = fr[ci].k[16];
  // a pass meets the ball on the forearms, just above the wrists; hits and serves on the hand
  const cp: [number, number] = opt.kind === "set" && wl && wr ? [(wl[0] + wr[0]) / 2 + dir * 0.03 * B, (wl[1] + wr[1]) / 2 - r * 1.1] : opt.kind === "pass" && wl && wr ? [(wl[0] + wr[0]) / 2 - dir * 0.05 * B, (wl[1] + wr[1]) / 2 - r * 1.05] : [hand[0] + dir * 0.02 * B, hand[1] - r * 0.9];
  const speed = (opt.speed ?? (opt.kind === "serve" ? 15 : opt.kind === "pass" ? 7 : opt.kind === "set" ? 8 : 17)) * PXM, ang = ((opt.angle ?? (opt.kind === "serve" ? 6 : opt.kind === "pass" ? 64 : opt.kind === "set" ? 68 : -18)) * Math.PI) / 180;
  const vx = dir * speed * Math.cos(ang), vy = -speed * Math.sin(ang);
  // before contact: a toss from the left hand, or a set from behind
  const toss = (opt.toss ?? 0.45) * PXM, up = Math.sqrt(2 * g * toss), tPeak = tc - up / g; // falling `up` px/s... peak above contact
  const tRel = opt.kind === "serve" ? 0.78 : tc - 1.1;
  return fr.map((f) => {
    const t = f.t;
    let p: [number, number];
    if (t >= tc) { const s = t - tc; p = [cp[0] + vx * s, cp[1] + vy * s + 0.5 * g * s * s]; }
    else if (opt.kind === "serve") {
      if (t < tRel) { const lh = f.k[19]; if (!lh) return null; p = [lh[0], lh[1] - r]; }
      else { // from release to contact along one arc: through the peak `toss` above contact at tPeak
        const s = t - tPeak; p = [cp[0], cp[1] - toss + 0.5 * g * s * s];
        const rh = fr.find((q) => q.t >= tRel)!.k[19]!, f0 = Math.min(1, (t - tRel) / Math.max(0.05, tPeak - tRel)); p[0] = rh[0] + (cp[0] - rh[0]) * Math.min(1, f0 * 1.2);
      }
    } else if (opt.kind === "pass" || opt.kind === "set") { const s = t - tc, vin = opt.kind === "set" ? [-dir * 1.5 * PXM, 5 * PXM] : [-dir * 11 * PXM, 3 * PXM]; p = [cp[0] + vin[0] * s, cp[1] + vin[1] * s + 0.5 * g * s * s]; }
    else { const s = t - tc, vin = [dir * 3 * PXM, 2.5 * PXM]; p = [cp[0] + vin[0] * s, cp[1] + vin[1] * s + 0.5 * g * s * s]; if (t < tRel) return null; }
    return p[0] < -r || p[0] > W + r || p[1] < -r || p[1] > Hh + r ? null : [p[0], p[1], r];
  });
}

/** A blocker from the front (filmed from across the net): moving along the net with a slide step or a crossover,
 * planting, jumping, landing. Lateral distance, speeds and hang time are known, so the footwork read can be checked.
 * Options: swing (arms swing down and up through the jump, the swing block) and two flaws: not square to the net at
 * takeoff, and drifting sideways in the air. Moves to the right of the picture. */
export function synthBlock(opt: { footwork?: "slide" | "cross"; swing?: boolean; notSquare?: boolean; drift?: boolean; fps?: number } = {}): PoseFrame[] {
  const fps = opt.fps || 60, PXM = B / 1.7, g = 9.81 * PXM, cross = opt.footwork === "cross", out: PoseFrame[] = [];
  const X0 = 500, D = (cross ? 2.4 : 1.5) * PXM, ts = 0.3, dur = cross ? 0.8 : 0.72, sw = 0.12 * B, foot = 0.1 * B;
  const tPlant = ts + dur, tTake = tPlant + 0.2, fl = 0.55, tLand = tTake + fl, end = tLand + 0.7, drift = (opt.drift ? 0.45 : 0.04) * PXM;
  const hipX = (t: number) => t < ts ? X0 : t < tPlant ? X0 + D * ease((t - ts) / dur) : t < tTake ? X0 + D : t < tLand ? X0 + D + drift * ((t - tTake) / fl) : X0 + D + drift;
  // each foot's touchdowns [time, x]; it swings in a low arc between them
  const R: [number, number][] = [[-1, X0 + foot]], L: [number, number][] = [[-1, X0 - foot]];
  if (cross) { const t1 = ts + 0.16, t2 = ts + 0.44, t3 = tPlant - 0.1;
    R.push([t1, hipX(t1) + foot + 0.08 * B]); L.push([t2, hipX(t2) + 0.2 * B]); R.push([t3, X0 + D + foot]); L.push([tPlant, X0 + D - foot]); }
  else { const t1 = ts + 0.2, t2 = ts + 0.36, t3 = tPlant - 0.12;
    R.push([t1, hipX(t1) + foot + 0.12 * B]); L.push([t2, hipX(t2) - foot + 0.02 * B]); R.push([t3, X0 + D + foot]); L.push([tPlant, X0 + D - foot]); }
  const footAt = (st: [number, number][], t: number): [number, number] => {
    for (let j = st.length - 1; j >= 0; j--) if (t >= st[j][0]) { const nx = st[j + 1]; if (!nx) return [st[j][1], 0]; const lo = j === 0 ? Math.max(ts - 0.05, nx[0] - 0.2) : Math.max(st[j][0] + 0.05, nx[0] - 0.2); if (t < lo) return [st[j][1], 0]; const f = (t - lo) / (nx[0] - lo); return [st[j][1] + (nx[1] - st[j][1]) * ease(f), Math.sin(Math.PI * f) * 0.05 * B]; }
    return [st[0][1], 0];
  };
  for (let i = 0; i * (1 / fps) <= end; i++) {
    const t = i / fps, k: (Pt | null)[] = Array.from({ length: 33 }, () => null), P = (j: number, x: number, y: number) => { k[j] = [x, y, 0.95]; };
    const air = t >= tTake && t < tLand, fa = (t - tTake) / fl, lift = air ? (g * fl / 2) * (t - tTake) - 0.5 * g * (t - tTake) ** 2 : 0;
    const dip = t >= tPlant && t < tTake ? Math.sin((Math.PI * (t - tPlant)) / (tTake - tPlant)) * 0.12 * B : 0;
    const settle = t >= tLand ? Math.min(1, (t - tLand) / 0.25) * 0.12 * B * (1 - Math.max(0, (t - tLand - 0.3) / 0.4)) : 0;
    const hy = STAND - lift + dip + settle, X = hipX(t);
    // turned while crossing over (the shoulders and hips narrow to the camera), square again at the plant
    let sq = cross && t > ts + 0.1 && t < tPlant - 0.05 ? 1 - 0.45 * Math.sin((Math.PI * (t - ts - 0.1)) / (dur - 0.15)) : 1;
    if (opt.notSquare && t >= tPlant - 0.1 && t < tLand) sq = 0.68;
    // arms: up in front at the shoulders while moving; a swing block drops them to the hips and swings up through takeoff
    let up = air ? 1 : t >= tLand ? Math.max(0.1, 1 - (t - tLand) * 2) : 0.5;
    if (opt.swing && t >= tPlant - 0.25 && t < tTake) up = t < tPlant ? 0.5 - 0.6 * ((t - (tPlant - 0.25)) / 0.25) : -0.1 + 1.1 * ease((t - tPlant) / (tTake - tPlant));
    if (!opt.swing && t >= tPlant && t < tTake) up = 0.5 + 0.5 * ((t - tPlant) / (tTake - tPlant));
    P(0, X, hy - 0.38 * B); P(11, X - sw * sq, hy - 0.29 * B); P(12, X + sw * sq, hy - 0.29 * B);
    const ey = hy - 0.14 * B - up * 0.3 * B, wy = hy - up * 0.62 * B;
    P(13, X - (sw + 0.03 * B) * sq, ey); P(14, X + (sw + 0.03 * B) * sq, ey); P(15, X - sw * sq, wy); P(16, X + sw * sq, wy); P(19, X - sw * sq, wy - 0.05 * B); P(20, X + sw * sq, wy - 0.05 * B);
    for (const side of [-1, 1]) {
      const [fx0, fy0] = air ? [(side < 0 ? L : R)[(side < 0 ? L : R).length - 1][1] + (X - (X0 + D)), lift] : footAt(side < 0 ? L : R, t);
      const hx = X + side * 0.09 * B * sq, ay = GROUND - 0.03 * B - fy0, ky = (hy + ay) / 2 - (dip + settle) * 0.2;
      P(side < 0 ? 23 : 24, hx, hy); P(side < 0 ? 25 : 26, (hx + fx0) / 2, ky); P(side < 0 ? 27 : 28, fx0, ay);
      P(side < 0 ? 29 : 30, fx0, ay + 0.02 * B); P(side < 0 ? 31 : 32, fx0 + side * 0.02 * B, ay + 0.03 * B);
    }
    out.push({ t, k });
  }
  return out;
}

/** A front or back set from the side: the setter is under the ball, sinks (0.35–0.8 s), then the legs extend first and
 * the arms follow, contact at the forehead at SET_CONTACT and release a tenth of a second later. Flaws: arms only (no
 * leg bend), leaning back on the back set (gives it away), one arm pushing more. Jump set: she's in the air at contact. */
export const SET_CONTACT = 1.0;
export function synthSet(opt: { fps?: number; back?: boolean; armsOnly?: boolean; leanBack?: boolean; jump?: boolean; lateLegs?: boolean } = {}): PoseFrame[] {
  const fps = opt.fps || 60, dir = 1, out: PoseFrame[] = [], tC = SET_CONTACT, tR = tC + 0.1, end = 1.8, PXM = B / 1.7, g = 9.81 * PXM;
  // arms: [t, upper arm, forearm]: hands come up to the forehead early, then extend up and out through the release
  const A = [[0, 1.3, 1.0], [0.4, -1.0, -2.2], [tC - 0.04, -1.0, -2.2], [tR, -1.35, -1.38], [tR + 0.25, -1.35, -1.38], [end, -0.6, -0.6]];
  const fl = 0.42, tTake = tC - fl / 2;
  for (let i = 0; i * (1 / fps) <= end; i++) {
    const t = i / fps, [u, f] = keyed(A, t);
    // the legs: a sink, then extension starting before the arms (0.8 → tR)
    const sinkF = opt.armsOnly ? 0.15 : 1, e0 = opt.lateLegs ? 1.02 : 0.8, e1 = opt.lateLegs ? tR + 0.08 : tR;
    const sink = (t < 0.35 ? 0 : t < e0 ? ease(Math.min(1, (t - 0.35) / 0.45)) : t < e1 ? 1 - ease((t - e0) / (e1 - e0)) : 0) * 0.1 * B * sinkF;
    const air = opt.jump && t >= tTake && t < tTake + fl, s = t - tTake, lift = air ? (g * fl / 2) * s - 0.5 * g * s * s : 0;
    const tr = opt.leanBack && t > tC - 0.05 ? 6 - 28 * Math.min(1, (t - tC + 0.05) / 0.15) : 6;
    const k: Key = { hx: 900, hy: STAND + sink - lift, feetY: GROUND - lift, stride: 0.1 * B, r: [u, f], l: [u, f + (0)], tr };
    out.push({ t, k: pose(k, dir) });
  }
  return out;
}

/** A hitting line: the same hitter taking several swings in one clip, standing between them (and walking back to
 * the start, which is a cut here). Each rep: [flaws, flight time]. */
export const LINE_REPS: [Flaw[], number][] = [[["no-arms-back", "low-elbow", "no-snap"], 0.55], [["low-elbow"], 0.6], [[], 0.64], [["no-snap"], 0.6]];
export function synthLine(opt: { fps?: number; gap?: number } = {}): PoseFrame[] {
  const fps = opt.fps || 30, gap = opt.gap ?? 2, out: PoseFrame[] = [];
  let t0 = 0;
  for (const [flaw, flight] of LINE_REPS) {
    const fr = synthAttack({ fps, flight, flaw });
    // standing still before the rep
    for (let i = 0; i < Math.round(gap * fps); i++) out.push({ t: t0 + i / fps, k: fr[0].k.map((p) => (p ? [p[0], p[1], p[2]] as Pt : null)) });
    t0 += Math.round(gap * fps) / fps;
    for (const f of fr) out.push({ ...f, t: t0 + f.t });
    t0 += fr[fr.length - 1].t + 1 / fps;
  }
  for (let i = 0; i < Math.round(gap * fps); i++) out.push({ t: t0 + i / fps, k: out[out.length - 1].k });
  return out;
}
