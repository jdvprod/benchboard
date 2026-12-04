import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../src/motion/mechanics";
import { synthAttack } from "../src/motion/synth";

// every frame rate, flight time and direction a coach's clip might have
const CASES: [number, number, 1 | -1][] = [];
for (const fps of [30, 60, 120]) for (const flight of [0.5, 0.6, 0.7]) for (const dir of [1, -1] as const) CASES.push([fps, flight, dir]);
const work = (flaw: any, [fps, flight, dir]: [number, number, 1 | -1]) => { const a = analyze(synthAttack({ fps, flight, dir, flaw }), "attack", { heightM: 1.7 }); return { a, ids: a.metrics.filter((m) => m.status === "work").map((m) => m.id) }; };

test("attack sweep: the hitting arm is found and a clean swing gets no flags, at any frame rate, flight or side", () => {
  for (const c of CASES) { const { a, ids } = work([], c); assert.equal(a.hand, "R", `hand at ${c}`); assert.deepEqual(ids, [], `clean swing flagged at ${c}`); }
});

test("attack sweep: each flaw is caught on its own, every time", () => {
  const expect: [string, string][] = [["low-elbow", "bow"], ["circular", "bow"], ["no-snap", "snap"], ["no-arms-back", "arms-back"], ["straight-arm", "ear"], ["stiff-landing", "land-knee"]];
  for (const [flaw, id] of expect) for (const c of CASES) assert.ok(work([flaw], c).ids.includes(id), `${flaw} missed (${id}) at ${c}`);
});

// real phone video: joints jitter a few pixels, some drop out for a frame, and the camera is rarely level
let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return u - 3; };
const rough = (fr: ReturnType<typeof synthAttack>, jit: number, drop: number, tilt: number) => { const c = Math.cos((tilt * Math.PI) / 180), s = Math.sin((tilt * Math.PI) / 180);
  return fr.map((f) => ({ ...f, k: f.k.map((p) => (!p || rnd() < drop ? null : [p[0] * c - p[1] * s + gauss() * jit, p[0] * s + p[1] * c + gauss() * jit, 0.6 + rnd() * 0.4] as [number, number, number])) })); };

test("attack sweep, rough video: a tilted, jittery clip is read, a clean swing stays clean, a low elbow is still caught", () => {
  for (const tilt of [-6, -3, 3, 6]) for (const fps of [30, 60]) {
    const clean = analyze(rough(synthAttack({ fps, flight: 0.6 }), 6, 0.05, tilt), "attack", { heightM: 1.7 });
    assert.ok(clean.ok, `tilt ${tilt}° at ${fps}: ${clean.reason}`);
    assert.deepEqual(clean.metrics.filter((m) => m.status === "work").map((m) => m.id), [], `clean swing flagged, tilt ${tilt}° at ${fps}`);
    const low = analyze(rough(synthAttack({ fps, flight: 0.6, flaw: ["low-elbow"] }), 6, 0.05, tilt), "attack", { heightM: 1.7 });
    assert.ok(low.metrics.some((m) => m.id === "bow" && m.status === "work"), `low elbow missed, tilt ${tilt}° at ${fps}`);
  }
});
