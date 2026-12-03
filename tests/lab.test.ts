import { test } from "node:test";
import assert from "node:assert/strict";
import { boxFor, decodeSimcc, fakeNet, fromInput, IN_H, IN_W, merge, refineLab, toTensorData } from "../src/motion/lab";
import { synthAttack } from "../src/motion/synth";
import type { Pt } from "../src/motion/mechanics";

test("lab box: around the joints, padded, in the model's 3:4 shape", () => {
  const k: (Pt | null)[] = Array(33).fill(null); [[100, 100], [140, 100], [110, 300], [130, 300], [120, 200], [115, 150]].forEach((p, i) => (k[[0, 11, 27, 28, 23, 24][i]] = [p[0], p[1], 1]));
  const b = boxFor(k)!;
  assert.ok(Math.abs(b[2] / b[3] - IN_W / IN_H) < 1e-9);
  assert.ok(b[3] >= 200 * 1.25 && b[1] - b[3] / 2 < 100 && b[1] + b[3] / 2 > 300);
  assert.equal(boxFor([[1, 1, 1], null]), null);
});

test("SimCC: peaks decode at half-pixel bins, the lower peak is the score; back to video pixels", () => {
  const K = 2, sx = new Float32Array(K * IN_W * 2), sy = new Float32Array(K * IN_H * 2);
  sx[0 * IN_W * 2 + 101] = 0.8; sy[0 * IN_H * 2 + 300] = 0.6; sx[1 * IN_W * 2 + 10] = 0.9; sy[1 * IN_H * 2 + 20] = 0.95;
  const d = decodeSimcc(sx, sy, K);
  assert.deepEqual(d[0].map((v) => +v.toFixed(3)), [50.5, 150, 0.6]); assert.deepEqual(d[1].map((v) => +v.toFixed(3)), [5, 10, 0.9]);
  const p = fromInput([96, 128, 1], [500, 400, 192, 256]); assert.deepEqual(p, [500, 400, 1]);
});

test("merge: RTMPose points replace MediaPipe's where confident; heels and toes from the feet; fingertips past the wrist", () => {
  const prev: (Pt | null)[] = Array(33).fill(null); prev[0] = [1, 1, 0.9];
  const rtm: Pt[] = Array.from({ length: 26 }, (_, i) => [i * 10, i * 10 + 5, i === 0 ? 0.1 : 0.9]);
  const k = merge(prev, rtm);
  assert.deepEqual(k[0], [1, 1, 0.9]); // low confidence: kept MediaPipe's
  assert.deepEqual(k[29], [240, 245, 0.9]); assert.deepEqual(k[31], [200, 205, 0.9]); // left heel, left big toe
  assert.ok(k[19] && k[19][0] > k[15]![0]); // fingertip past the wrist along the forearm
});

test("tensor: RGBA → normalized planes, RGB or BGR", () => {
  const px = new Uint8ClampedArray(IN_W * IN_H * 4); px[0] = 255; px[1] = 0; px[2] = 0;
  const rgb = toTensorData(px), bgr = toTensorData(px, true), n = IN_W * IN_H;
  assert.ok(Math.abs(rgb[0] - (255 - 123.675) / 58.395) < 1e-5 && Math.abs(bgr[2 * n] - (255 - 103.53) / 57.375) < 1e-5);
});

test("refineLab: noisy MediaPipe joints come back where the (stand-in) model sees them, through box, crop and decode", async () => {
  const truth = synthAttack({ fps: 30 }), noisy = truth.map((f, i) => ({ t: f.t, k: f.k.map((p, j) => (p ? [p[0] + Math.sin(i * 7 + j) * 12, p[1] + Math.cos(i * 5 + j) * 12, 0.6] as Pt : null)), w: [] as unknown }));
  for (const f of noisy) f.k[29] = null; // MediaPipe lost a heel
  let last: { k: (Pt | null)[]; box: [number, number, number, number] } | null = null;
  const grab = async (t: number, box: [number, number, number, number]) => { last = { k: truth.find((f) => Math.abs(f.t - t) < 1e-9)!.k, box }; return new Uint8ClampedArray(IN_W * IN_H * 4); };
  const r = await refineLab(noisy, grab, { net: fakeNet(() => last) });
  assert.ok(r.score > 0.5, String(r.score)); // the sample has no eyes or ears, so those score 0
  let worst = 0;
  r.frames.forEach((f, i) => { for (const j of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) { const a = f.k[j]!, b = truth[i].k[j]!; worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1])); } assert.ok(f.k[29], "heel filled from RTMPose"); assert.equal(f.w, noisy[i].w, "3D estimate kept for angles"); });
  // within a bin's width (a box is several hundred pixels across a 384-bin axis)
  assert.ok(worst < 4, `worst ${worst.toFixed(2)} px`);
});
