import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanPlays, LIBRARY } from "../src/sports/volleyball/playbook";
import { ballAt, spotAt, timed } from "../src/sports/volleyball/playMotion";

test("the library is big and every play has six players on our side", () => {
  assert.ok(LIBRARY.length >= 50, String(LIBRARY.length));
  for (const p of LIBRARY) { assert.equal(p.spots.length, 6, p.id); for (const s of p.spots) assert.ok(s.x > -2 && s.x < 11 && s.y > -3 && s.y < 9.2, p.id); }
  assert.equal(new Set(LIBRARY.map((p) => p.id)).size, LIBRARY.length);
  assert.equal(LIBRARY.filter((p) => p.kind === "rotation").length, 6);
});

test("nobody teleports: positions change smoothly through every play", () => {
  for (const p of LIBRARY) {
    const tl = timed(p);
    for (const s of p.spots) { let last = spotAt(s, 0, tl); for (let i = 1; i <= 400; i++) { const q = spotAt(s, i / 400, tl); assert.ok(Math.hypot(q.x - last.x, q.y - last.y) < 0.12, `${p.id} ${s.r} jumps at ${i}`); last = q; } }
  }
});

test("in full plays the ball meets the hitter in the air at contact", () => {
  for (const p of LIBRARY.filter((x) => x.kind === "rally")) {
    const f = p.flight!, hit = f[3], tc = hit[3];
    const near = p.spots.map((s) => { const q = spotAt(s, tc, true); return { d: Math.hypot(q.x - hit[0], q.y - hit[1]), z: q.z }; }).sort((a, b) => a.d - b.d)[0];
    assert.ok(near.d < 1.2, `${p.id}: nearest player ${near.d.toFixed(2)} m from the ball`);
    assert.ok(near.z > 0.3, `${p.id}: the hitter is in the air (${near.z.toFixed(2)})`);
    const b = ballAt(p, tc)!; assert.ok(Math.abs(b[2] - hit[2]) < 0.01);
    assert.ok(ballAt(p, 1)![1] > 9, `${p.id} lands on their side`);
  }
});

test("shared plays keep their timing through the server check", () => {
  const p = LIBRARY.find((x) => x.id === "r-slide")!;
  const back = cleanPlays(JSON.parse(JSON.stringify([p])))[0];
  assert.deepEqual(back.flight, p.flight!.map((f) => [f[0], f[1], f[2], f[3], f[4] ?? 0]));
  assert.deepEqual(back.spots.map((s) => s.keys || null), p.spots.map((s) => s.keys || null));
  assert.equal(back.dur, p.dur);
  assert.equal(cleanPlays([{ spots: [], flight: "x" }]).length, 0);
});

import { teamCss, TEAM_COLORS } from "../src/app/theme";
test("every team color makes a readable highlight on dark and light screens", () => {
  const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0); };
  const cr = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  for (const [c] of [...TEAM_COLORS, ["#FFFF00"], ["#000000"], ["#ffffff"]] as [string][]) {
    const css = teamCss(c), dark = css.match(/data-theme="dark"\]\{--hi:(#[0-9a-f]{6});--hi-ink:(#[0-9A-F]{6})/i)!, light = css.match(/^:root\{--hi:(#[0-9a-f]{6});--hi-ink:(#[0-9A-F]{6})/i)!;
    assert.ok(cr(dark[1], "#0D1624") >= 4.5, `${c} on dark: ${dark[1]}`);
    assert.ok(cr(light[1], "#FFFFFF") >= 3, `${c} on light: ${light[1]}`);
    assert.ok(cr(dark[1], dark[2]) >= 4.5 && cr(light[1], light[2]) >= 4.5, `${c} button text`);
  }
});
