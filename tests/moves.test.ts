import { test } from "node:test";
import assert from "node:assert/strict";
import { footPath, HEAT, movesOf } from "../src/film/auto/moves";
import { homography } from "../src/motion/movement";

// a straight-down "camera": pixels are centimetres of court (x right, image y down = court y up from the near line)
const corners: [number, number][] = [[0, 1800], [900, 1800], [900, 0], [0, 0]];
const h = homography(corners, [[0, 0], [9, 0], [9, 18], [0, 18]])!;
/** A player whose feet go through court points (film metres, near side) at times. */
const track = (id: number, pts: [number, number, number][], jitter = 0) => {
  let s = id * 7; const j = () => { s = (s * 16807) % 2147483647; return (s / 2147483647 - 0.5) * jitter; };
  return { id, pts: pts.map(([t, x, y]) => ({ t, score: 1, box: [x * 100 - 20 + j(), (1800 - y * 100) - 170 + j(), 40, 170] as [number, number, number, number] })) };
};
/** A run from (x0, y0) to (x1, y1) at `speed` m/s, sampled 20 times a second. */
const run = (t0: number, a: [number, number], b: [number, number], speed: number): [number, number, number][] => {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]), T = d / speed, out: [number, number, number][] = [];
  for (let t = 0; t <= T + 1e-9; t += 0.05) out.push([t0 + t, a[0] + ((b[0] - a[0]) * t) / T, a[1] + ((b[1] - a[1]) * t) / T]);
  return out;
};

test("distance and top speed: a 6 m sprint at 5 m/s then a 3 m shuffle, with detector jitter", () => {
  const pts = [...run(0, [1, 2], [7, 2], 5), ...run(1.3, [7, 2], [7, 5], 2)];
  const M = movesOf([{ tracks: [track(1, pts, 6)] }], h, () => "maya", () => "near");
  assert.ok(Math.abs(M.maya.d - 9) < 0.6, `distance ${M.maya.d}`);
  assert.ok(Math.abs(M.maya.top - 5) < 0.5, `top speed ${M.maya.top}`);
  assert.equal(M.maya.rallies, 1);
});

test("a mix-up between two players (a jump of 6 m in a frame) adds nothing", () => {
  const pts = [...run(0, [1, 2], [2, 2], 1), [1.05, 8, 2] as [number, number, number], ...run(1.1, [8, 2], [8, 3], 1)];
  const M = movesOf([{ tracks: [track(1, pts)] }], h, () => "maya", () => "near");
  assert.ok(M.maya.d < 2.6, `distance ${M.maya.d}`);
});

test("the heat map is on our side of the app's court, whichever end we play", () => {
  const still = (x: number, y: number): [number, number, number][] => Array.from({ length: 21 }, (_, i) => [i * 0.05, x, y]);
  const near = movesOf([{ tracks: [track(1, still(7.5, 1.5))] }], h, () => "p", () => "near").p, far = movesOf([{ tracks: [track(1, still(1.5, 16.5))] }], h, () => "p", () => "far").p;
  const cell = (m: typeof near) => { const i = m.heat.indexOf(Math.max(...m.heat)); return [i % HEAT.cols, Math.floor(i / HEAT.cols) + HEAT.y0]; };
  assert.deepEqual(cell(near), [7, 16], "near side, camera's right back: our zone 1");
  assert.deepEqual(cell(far), [7, 16], "far side, camera's left back: still our zone 1");
});

test("only named tracks count, each player separately", () => {
  const M = movesOf([{ tracks: [track(1, run(0, [1, 1], [4, 1], 3)), track(2, run(0, [5, 1], [5, 4], 3)), track(3, run(0, [2, 6], [2, 8], 3))] }], h, (_, id) => (id === 1 ? "a" : id === 2 ? "b" : null), () => "near");
  assert.deepEqual(Object.keys(M).sort(), ["a", "b"]);
  assert.ok(footPath(track(9, run(0, [1, 1], [2, 1], 1)), h, "near").length > 5);
});
