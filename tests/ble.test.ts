import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePmdAcc, pmdStart, parsePuck, calibrated } from "../src/motion/ble";
import { JumpCounter, synthSensor, G } from "../src/motion/jumpSensor";

const header = (ft: number, ts = 123456789n) => { const b = [0x02]; for (let i = 0; i < 8; i++) b.push(Number((ts >> BigInt(8 * i)) & 0xffn)); b.push(ft); return b; };
const le16 = (v: number) => { const u = v & 0xffff; return [u & 0xff, u >> 8]; };
/** Packs values into little-endian bit fields, the way Polar's delta frames are packed. */
const pack = (vals: number[], bits: number) => { const out: number[] = []; let acc = 0n, n = 0; for (const v of vals) { acc |= (BigInt(v) & ((1n << BigInt(bits)) - 1n)) << BigInt(n); n += bits; } const bytes = Math.ceil(n / 8); for (let i = 0; i < bytes; i++) out.push(Number((acc >> BigInt(8 * i)) & 0xffn)); return out; };

test("Polar accelerometer frames: plain 16-bit samples and delta-compressed samples decode to milli-g", () => {
  const plain = parsePmdAcc(new Uint8Array([...header(0x01), ...le16(10), ...le16(-20), ...le16(1000), ...le16(-5), ...le16(7), ...le16(-1000)]))!;
  assert.equal(plain.ts, 123456789n);
  assert.deepEqual(plain.samples, [[10, -20, 1000], [-5, 7, -1000]]);
  // reference (100, -50, 980), then 3 samples with 4-bit deltas, then 2 with 6-bit deltas
  const d1 = [1, -2, 3, -1, 0, 7, -8, 2, 1], d2 = [20, -31, 5, -3, 0, 12];
  const frame = [...header(0x80), ...le16(100), ...le16(-50), ...le16(980), 4, 3, ...pack(d1, 4), 6, 2, ...pack(d2, 6)];
  const d = parsePmdAcc(new Uint8Array(frame))!;
  assert.deepEqual(d.samples, [[100, -50, 980], [101, -52, 983], [100, -52, 990], [92, -50, 991], [112, -81, 996], [109, -81, 1008]]);
  assert.equal(parsePmdAcc(new Uint8Array([0x01, 0, 0])), null);
});

test("Polar stream settings: fastest rate up to 200 Hz, widest range, 16-bit", () => {
  // answer: [F0, 01, 02, status 0, more 0, setting 0 (rate) ×4: 25 50 100 200, setting 1 (res) ×1: 16, setting 2 (range) ×3: 2 4 8]
  const ans = new Uint8Array([0xf0, 0x01, 0x02, 0x00, 0x00, 0x00, 4, ...le16(25), ...le16(50), ...le16(100), ...le16(200), 0x01, 1, ...le16(16), 0x02, 3, ...le16(2), ...le16(4), ...le16(8)]);
  const s = pmdStart(ans);
  assert.equal(s.rate, 200);
  assert.deepEqual([...s.cmd], [0x02, 0x02, 0x00, 0x01, 200, 0, 0x01, 0x01, 16, 0, 0x02, 0x01, 8, 0]);
  assert.equal(pmdStart(new Uint8Array([0xf0, 0x01, 0x02, 0x00, 0x00, 0x00, 1, ...le16(52), 0x02, 1, ...le16(8)])).rate, 52);
});

test("Puck.js lines: raw readings, calibrated at rest, count jumps like the phone does", () => {
  const data = synthSensor([0.5, 0.6], 104), raw = 16384 / G; // a ±2 g accelerometer: 16384 per g
  let text = ""; for (let i = 0; i < data.length; i += 10) text += "A" + Math.round(data[i].t * 1000) + "," + data.slice(i, i + 10).map((x) => Math.round(Math.max(0, x.a) * raw)).join(",") + "\n";
  const c = new JumpCounter(); const feed = calibrated((t, a) => c.push(t, a));
  // arrives in pieces, cut mid-line
  let rest = ""; for (let i = 0; i < text.length; i += 37) rest = parsePuck(rest + text.slice(i, i + 37), feed);
  c.push(1e6, G);
  assert.equal(c.jumps.length, 2);
  assert.ok(Math.abs(c.jumps[1].flight - 0.6) < 0.03, String(c.jumps[1].flight));
});

import { parseWit, sampleClock, WIT_RATE_100 } from "../src/motion/ble";
test("WitMotion packets: 0x55 0x61, acceleration /32768 × 16 g, split packets kept for the next message", () => {
  const pkt = (ax: number, ay: number, az: number) => { const v = (g: number) => { const r = Math.round((g / 16) * 32768) & 0xffff; return [r & 0xff, r >> 8]; }; return [0x55, 0x61, ...v(ax), ...v(ay), ...v(az), ...Array(12).fill(0)]; };
  const stream = [0x00, 0x12, ...pkt(0, 0, 1), ...pkt(0.5, -0.25, 2), ...pkt(0.01, 0.02, 0.03)];
  const got: [number, number, number][] = [];
  const tail = parseWit(new Uint8Array(stream.slice(0, 30)), got);
  assert.equal(got.length, 1); assert.ok(Math.abs(got[0][2] - 1) < 1e-3);
  const rest = new Uint8Array([...tail, ...stream.slice(30)]); parseWit(rest, got);
  assert.equal(got.length, 3); assert.ok(Math.abs(got[1][0] - 0.5) < 1e-3 && Math.abs(got[1][1] + 0.25) < 1e-3 && Math.abs(got[1][2] - 2) < 1e-3);
  assert.deepEqual(WIT_RATE_100, [0xff, 0xaa, 0x03, 0x09, 0x00]);
});
test("clockless samples are spaced at the rate and re-anchored when they drift", () => {
  const c = sampleClock(100), a = c(10, 5), b = c(10.05, 5);
  assert.ok(Math.abs(a[4] - 10) < 1e-9 && Math.abs(a[1] - a[0] - 0.01) < 1e-9);
  assert.ok(Math.abs(b[0] - (a[4] + 0.01)) < 1e-9);
  const d = c(20, 2); assert.ok(Math.abs(d[1] - 20) < 1e-9);
});
