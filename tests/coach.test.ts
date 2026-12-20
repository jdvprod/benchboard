import { test } from "node:test";
import assert from "node:assert/strict";
import { coachPrompt, coachStarters } from "../src/motion/coachPrompt";

const rep = {
  skill: "attack" as const, view: "side" as const, hand: "R" as const, score: 72, jump: 0.48, quality: 0.93,
  metrics: [
    { id: "contact", label: "Contact height", value: 2.61, text: "2.61 m", target: "Arm fully up", status: "ok" as const, cue: "Reach up", group: "Contact" },
    { id: "plant", label: "Plant angle", value: null, text: "n/a", target: "", status: "info" as const, cue: "" },
  ],
  cues: ["Swing the arms all the way back on the last two steps."],
};

test("AI coach: grounded on the rep's numbers, targets and fix order", () => {
  const p = coachPrompt({ rep, pos: "OH", level: "16U club", past: [{ at: "2026-11-01", score: 60, jump: 0.44 }, { at: "2026-12-01", score: 68, jump: 0.46 }] }, "How do I jump higher?");
  assert.match(p, /attack \(spike\), side view, right hand\. Mechanics score 72\/100\. Jump 48 cm \(19 in\)/);
  assert.match(p, /- Contact \/ Contact height: 2\.61 m \| Arm fully up \| ok/);
  assert.doesNotMatch(p, /Plant angle/, "unmeasured info lines are left out");
  assert.match(p, /FIX FIRST \(the lab's order\): 1\. Swing the arms/);
  assert.match(p, /position OH; level 16U club/);
  assert.match(p, /HISTORY \(oldest first\): 2026-11-01 score 60 jump 44cm; 2026-12-01 score 68 jump 46cm/);
  assert.match(p, /never invent measurements/);
  assert.match(p, /pain, injury/);
  assert.match(p, /QUESTION: How do I jump higher\?$/);
});

test("AI coach: general questions without a rep, history carried, long questions cut", () => {
  const p = coachPrompt({}, "x".repeat(900), [{ q: "first?", a: "answer one" }]);
  assert.match(p, /No rep on screen/);
  assert.match(p, /Q: first\?\nA: answer one/);
  assert.equal(p.split("QUESTION: ")[1].length, 500);
  assert.equal(coachStarters(null).length, 4);
  assert.ok(coachStarters(rep).some((s) => /inches/.test(s)), "a jump on the rep suggests a jump question");
});
