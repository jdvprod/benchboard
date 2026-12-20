import { test } from "node:test";
import assert from "node:assert/strict";
import { bestBefore, skillRatings, weekStreak } from "../src/motion/progress";
import { fixMoments } from "../src/motion/fixes";

const reps = [ // newest first, as stored
  { at: "2026-12-18", skill: "attack", score: 74, jump: 0.5 },
  { at: "2026-12-10", skill: "serve", score: 81, jump: null },
  { at: "2026-12-09", skill: "attack", score: 70, jump: 0.52 },
  { at: "2026-12-01", skill: "jump", test: "cmj", score: null, jump: 0.55 },
  { at: "2026-11-20", skill: "attack", score: 62, jump: 0.47 },
];

test("skill ratings: latest score per skill, change since the rep before, overall", () => {
  const r = skillRatings(reps);
  assert.deepEqual(r.skills.map((s) => [s.skill, s.score, s.change, s.reps, s.best]), [["serve", 81, null, 1, 81], ["attack", 74, 4, 3, 74]]);
  assert.equal(r.overall, 78);
  assert.equal(skillRatings([]).overall, null);
});

test("personal bests are per skill and per jump test", () => {
  assert.deepEqual(bestBefore(reps, "attack"), { jump: 0.52, score: 74, n: 3 });
  assert.deepEqual(bestBefore(reps, "jump", "cmj"), { jump: 0.55, score: null, n: 1 });
  assert.deepEqual(bestBefore(reps, "jump", "drop"), { jump: null, score: null, n: 0 });
});

test("week streak counts weeks in a row, and this week can still be coming", () => {
  assert.equal(weekStreak(reps, "2026-12-19"), 3); // weeks of Dec 14, Dec 7, Nov 30; no rep the week of Nov 23
  assert.equal(weekStreak(reps, "2026-12-22"), 3, "nothing yet this week: counts from last week");
  assert.equal(weekStreak(reps, "2027-01-05"), 0, "a missed week ends it");
});

test("fix first: worst first, each with the phase where it shows", () => {
  const f = fixMoments({
    phases: [{ id: "plant", label: "Arms back", i: 1, t: 0.4 }, { id: "contact", label: "Contact", i: 5, t: 0.9 }, { id: "landing", label: "Landing", i: 8, t: 1.3 }],
    metrics: [
      { id: "a", label: "Arm swing", value: 1, text: "", target: "", status: "ok", cue: "ok one", group: "Contact" },
      { id: "kv", label: "Knee valgus", value: 1, text: "", target: "", status: "work", cue: "knees out" },
      { id: "s", label: "Speed", value: 1, text: "", target: "", status: "work", cue: "ball", group: "Ball" },
      { id: "g", label: "Good", value: 1, text: "", target: "", status: "good", cue: "" },
    ],
  });
  assert.deepEqual(f.map((x) => [x.cue, x.phase, x.t]), [["knees out", "Landing", 1.3], ["ok one", "Contact", 0.9]]);
});
