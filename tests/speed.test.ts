import { test } from "node:test";
import assert from "node:assert/strict";
import { ballAbove, cameraFromCorners, fly, launch, mph, shotSpeed, toPixel, type V3 } from "../src/film/auto/speed";

/** A real-looking camera: on a tripod 3.5 m up, 4 m behind the near baseline, tilted down at the court, 1080p. */
function rig(f = 1400, w = 1920, h = 1080, camX = 4.5, camY = -4, camZ = 3.5) {
  const C: V3 = [camX, camY, camZ], look: V3 = [4.5, 9, 0];
  const fwd = norm1(sub(look, C)), right = norm1(cross(fwd, [0, 0, 1])), down = cross(fwd, right);
  const R = [right, down, fwd]; // rows: camera x (right), y (down), z (forward)
  const t = R.map((r) => -(r[0] * C[0] + r[1] * C[1] + r[2] * C[2])) as V3;
  const cam = { K: [[f, 0, w / 2], [0, f, h / 2], [0, 0, 1]], R, t, C, f };
  const px = (p: V3) => toPixel(cam as any, p);
  return { px, corners: ([[0, 0, 0], [9, 0, 0], [9, 18, 0], [0, 18, 0]] as V3[]).map((p) => px(p)) as [number, number][], w, h, C, f };
}
function norm1(a: V3): V3 { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n]; }
function sub(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a: V3, b: V3): V3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

test("the camera comes back from the four court corners: its height, distance and lens", () => {
  const r = rig(), cam = cameraFromCorners(r.corners, r.w, r.h)!;
  assert.ok(cam, "a camera");
  assert.ok(Math.abs(cam.f - r.f) / r.f < 0.01, `focal ${cam.f}`);
  assert.ok(Math.hypot(cam.C[0] - r.C[0], cam.C[1] - r.C[1], cam.C[2] - r.C[2]) < 0.05, `camera at ${cam.C.map((x) => x.toFixed(2))}`);
});

test("a point in the air comes back from its pixel and the spot under it", () => {
  const r = rig(), cam = cameraFromCorners(r.corners, r.w, r.h)!, p: V3 = [3, 7.5, 3.1];
  const q = ballAbove(cam, r.px(p), [3, 7.5]);
  assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.02, q.join(","));
});

test("launch finds the one velocity that makes the flight (drag included)", () => {
  const p0: V3 = [1, 18.5, 3], v0: V3 = [1.5, -20, 2.5], T = 0.9, p1 = fly(p0, v0, T), v = launch(p0, p1, T)!;
  assert.ok(Math.hypot(v[0] - v0[0], v[1] - v0[1], v[2] - v0[2]) < 0.01);
});

test("serve and swing speeds from the film match the true speed off the hand, within a few percent", () => {
  const r = rig(), cam = cameraFromCorners(r.corners, r.w, r.h)!, fps = 30;
  const shots: { p0: V3; v0: V3; foot0: [number, number]; name: string }[] = [
    { name: "jump serve", p0: [7.5, -0.5, 3.0], v0: [-1.2, 22, 1.0], foot0: [7.4, -0.8] },
    { name: "float serve", p0: [2, -0.5, 2.4], v0: [1, 14, 3.5], foot0: [2, -0.6] },
    { name: "outside swing", p0: [1, 8.5, 3.1], v0: [2.5, 16, -6], foot0: [1, 8.2] },
  ];
  for (const s of shots) {
    // where the ball meets a defender's arms (about 0.8 m up) or a passer: the first moment it's that low on their side
    let T = 0.05; while (T < 3 && fly(s.p0, s.v0, T)[2] > 0.8) T += 0.001;
    const p1 = fly(s.p0, s.v0, T), t0 = 10, t1 = t0 + Math.round(T * fps) / fps; // touches land on frames
    const sp = shotSpeed(cam, t0, r.px(s.p0), s.foot0, t1, r.px(p1), [p1[0], p1[1] + 0.2], 1 / fps)!;
    const truth = Math.hypot(...s.v0), err = Math.abs(sp.v - truth) / truth;
    assert.ok(err < 0.05, `${s.name}: ${mph(sp.v).toFixed(1)} mph vs true ${mph(truth).toFixed(1)}`);
    assert.ok(sp.lo <= truth * 1.02 && sp.hi >= truth * 0.98, `${s.name}: range ${mph(sp.lo).toFixed(1)}–${mph(sp.hi).toFixed(1)} holds ${mph(truth).toFixed(1)}`);
    assert.ok(Math.abs(sp.h0 - s.p0[2]) < 0.35, `${s.name}: contact height ${sp.h0.toFixed(2)}`);
  }
});

test("with the ball seen in flight, the fit through every sighting: within 3%, its range holding the truth (and tight for a serve), even with 2-pixel detector noise", () => {
  const r = rig(), cam = cameraFromCorners(r.corners, r.w, r.h)!, fps = 30;
  let seed = 5; const noise = () => { seed = (seed * 16807) % 2147483647; return ((seed / 2147483647) - 0.5) * 4; };
  for (const s of [{ p0: [7.5, -0.5, 3.0] as V3, v0: [-1.2, 22, 1.0] as V3, foot: [7.4, -0.8] as [number, number] }, { p0: [1, 8.5, 3.1] as V3, v0: [2.5, 16, -6] as V3, foot: [1, 8.2] as [number, number] }]) {
    let T = 0.05; while (T < 3 && fly(s.p0, s.v0, T)[2] > 0.8) T += 0.001;
    const off = 0.4 / fps, t0 = 10, contact = t0 - off; // the true contact fell between frames
    const flight: { t: number; px: [number, number] }[] = [];
    for (let k = 1; t0 + k / fps < contact + T; k++) { const p = fly(s.p0, s.v0, t0 + k / fps - contact), q = r.px(p); flight.push({ t: t0 + k / fps, px: [q[0] + noise(), q[1] + noise()] }); }
    const p1 = fly(s.p0, s.v0, T), t1 = t0 + Math.round((T - off) * fps) / fps;
    const sp = shotSpeed(cam, t0, r.px(fly(s.p0, s.v0, off)), s.foot, t1, r.px(p1), [p1[0], p1[1] + 0.2], 1 / fps, flight)!;
    const truth = Math.hypot(...s.v0);
    assert.ok(sp.fit, "fitted through the flight");
    assert.ok(Math.abs(sp.v - truth) / truth < 0.03, `${mph(sp.v).toFixed(1)} vs ${mph(truth).toFixed(1)} mph`);
    assert.ok(sp.lo <= truth && sp.hi >= truth, `range ${mph(sp.lo).toFixed(1)}–${mph(sp.hi).toFixed(1)} holds ${mph(truth).toFixed(1)}`);
    // a serve flies long enough for a tight range; a short swing away from the camera honestly can't be pinned as close
    if (s.p0[1] < 0) assert.ok(sp.hi - sp.lo < truth * 0.08, `range ${mph(sp.lo).toFixed(1)}–${mph(sp.hi).toFixed(1)}`);
  }
});
