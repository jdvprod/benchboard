import { test } from "node:test";
import assert from "node:assert/strict";
import { findReps } from "../src/motion/reps";
import { LINE_REPS, synthLine, synthServe, synthJumps } from "../src/motion/synth";
import { analyze } from "../src/motion/mechanics";

test("finding reps: every swing in a hitting line, each window holding its approach and landing", () => {
  const fr = synthLine({ fps: 10 });
  const reps = findReps(fr);
  assert.equal(reps.length, LINE_REPS.length, JSON.stringify(reps));
  for (const r of reps) assert.equal(r.kind, "jump");
  // each window analyzed at full rate gives a real rep with a contact
  const full = synthLine({ fps: 30 });
  for (const r of reps) {
    const win = full.filter((f) => f.t >= r.start && f.t <= r.end).map((f) => ({ ...f, t: f.t - r.start }));
    const a = analyze(win, "attack", { heightM: 1.7 });
    assert.ok(a.ok && a.phases.some((p) => p.id === "contact"), `rep at ${r.at.toFixed(1)}: ${a.ok ? a.phases.map((p) => p.id) : a.reason}`);
  }
  // the flight times come out in order: 0.55, 0.6, 0.64, 0.6
  const air = reps.map((r) => r.air!);
  assert.ok(air[2] > air[0], air.join(","));
});

test("finding reps: standing serves count by the hand going over the head; a still clip has none", () => {
  const s = synthServe({ fps: 30 }), still = s.slice(0, 1);
  const two = [...s, ...s.map((f) => ({ ...f, t: f.t + s[s.length - 1].t + 1.5 }))];
  const reps = findReps(two);
  assert.ok(reps.length === 2, JSON.stringify(reps));
  assert.equal(findReps(Array.from({ length: 60 }, (_, i) => ({ t: i / 30, k: still[0].k }))).length, 0);
});

test("finding reps: a set of tuck jumps is one rep, not ten", () => {
  const reps = findReps(synthJumps({ kind: "tuck", fps: 30, n: 10 }));
  assert.equal(reps.length, 1, JSON.stringify(reps));
});
