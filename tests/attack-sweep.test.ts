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
