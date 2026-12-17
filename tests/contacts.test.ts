import { test } from "node:test";
import assert from "node:assert/strict";
import { hitsOf, keepHits, nearHit, HitListener } from "../src/film/contacts";
import { synthRally, SIDEOUT, toCourt } from "../src/film/auto/synth";
import { arcAt, readRally } from "../src/film/auto/pipeline";

/** Ten seconds of gym: rumble and a crowd that swells, seven ball contacts (one soft dig), a whistle, a shout and a squeak. */
function gym() {
  const sr = 16000, N = sr * 10, x = new Float32Array(N); let s = 3; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  let lp = 0; for (let i = 0; i < N; i++) { lp += 0.05 * (rnd() - lp); const swell = 1 + 2 * Math.max(0, Math.sin((i / sr) * 0.9)); x[i] = 0.05 * lp * swell + 0.004 * rnd() * swell; }
  const pops = [1.0, 2.3, 3.4, 4.4, 4.9, 6.1, 7.1];
  for (const t of pops) { const a = t === 4.9 ? 0.04 : 0.25; for (let i = 0; i < 0.06 * sr; i++) x[Math.round(t * sr) + i] += a * rnd() * 2 * Math.exp(-i / (0.006 * sr)); }
  for (let i = 0; i < 0.6 * sr; i++) x[8 * sr + i] += 0.3 * Math.sin((2 * Math.PI * 3100 * i) / sr) * Math.min(1, i / (0.02 * sr));
  for (let i = 0; i < 0.5 * sr; i++) x[Math.round(5.5 * sr) + i] += 0.15 * rnd() * Math.min(1, i / (0.2 * sr));
  for (let i = 0; i < 0.12 * sr; i++) x[Math.round(6.6 * sr) + i] += 0.1 * Math.sin((2 * Math.PI * 1200 * i) / sr) * Math.min(1, i / (0.03 * sr));
  return { sr, x, pops };
}

test("contacts: every pop heard, even a soft dig; the whistle, a shout and a shoe squeak aren't", () => {
  const { sr, x, pops } = gym();
  const h = hitsOf(x, sr);
  assert.deepEqual(h.map((p) => Math.round(p.t * 100) / 100), pops);
  // fed in odd-sized slices, as a long film's sound arrives: the same answer
  const L = new HitListener(sr); for (let i = 0; i < x.length; i += 7777) L.push(x.subarray(i, i + 7777));
  assert.deepEqual(L.hits, h);
});

test("contacts kept with the match: only inside rallies, loud enough, to the hundredth", () => {
  const hits = [{ t: 0.5, s: 20 }, { t: 3.123, s: 15 }, { t: 3.5, s: 5 }, { t: 20, s: 30 }];
  assert.deepEqual(keepHits(hits, [{ start: 2, end: 10 }]), [0.5, 3.12]);
  assert.equal(nearHit([1, 2, 3], 2.06, 0.1), 2); assert.equal(nearHit([1, 2, 3], 2.5, 0.1), null); assert.equal(nearHit(undefined, 1, 1), null);
});

test("a flight's arc carries the ball into a gap", () => {
  const pts = [0, 0.1, 0.2, 0.3, 0.4].map((t) => ({ t, x: 100 + 300 * t, y: 500 - 800 * t + 490 * t * t }));
  const [x, y] = arcAt(pts, 0.6)!;
  assert.ok(Math.abs(x - 280) < 0.5 && Math.abs(y - (500 - 480 + 176.4)) < 0.5);
  assert.equal(arcAt(pts.slice(0, 3), 0.5), null, "needs four points");
  assert.equal(arcAt(pts, 1.2), null, "won't reach past half a second");
});

test("film + sound: a touch hidden from the camera is found by its sound, and the rally reads right", () => {
  const want = "serve receive set attack dig set attack";
  let camera = 0, both = 0, n = 0;
  for (const seed of [7, 11, 23, 42]) {
    const { frames, truth } = synthRally(SIDEOUT, [5, 14], { seed });
    const hits = truth.map((x) => +(x.t + 0.004).toFixed(3));
    assert.equal(readRally(frames, toCourt, { hits }).touches.map((t) => t.skill).join(" "), want, "sound doesn't upset a clean read");
    for (let k = 1; k < truth.length; k++) {
      const fr = frames.map((f) => (Math.abs(f.t - truth[k].t) < 0.25 ? { ...f, balls: f.balls.filter((b) => b.x === 1810) } : f));
      n++;
      if (readRally(fr, toCourt).touches.map((t) => t.skill).join(" ") === want) camera++;
      const r = readRally(fr, toCourt, { hits: [...hits, 0.4].sort((a, b) => a - b) });
      if (r.touches.map((t) => t.skill).join(" ") === want) both++;
      assert.ok(r.touches.filter((t) => t.heard).length <= 1);
    }
  }
  assert.equal(both, n, `with sound ${both}/${n}`);
  assert.ok(camera < n / 2, `the camera alone gets ${camera}/${n}: the test hides enough`);
});

test("touch times take the sound's finer clock", () => {
  const { frames, truth } = synthRally(SIDEOUT, [5, 14], { seed: 7 });
  const r = readRally(frames, toCourt, { hits: truth.map((x) => x.t) });
  r.touches.forEach((t, i) => assert.ok(Math.abs(t.t - truth[i].t) < 0.001, `${t.skill} at ${t.t} vs ${truth[i].t}`));
});
