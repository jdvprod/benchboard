import { test } from "node:test";
import assert from "node:assert/strict";
import { check, Course, naia, RULES, starter } from "../src/recruit/eligRules";

let n = 0; const id = () => "c" + n++;
const graded = (g: Course["grade"]) => starter(id).map((c) => ({ ...c, grade: g }));

test("starter plan meets Division I and II once passed with Bs", () => {
  const c = graded("B");
  const d1 = check(c, RULES.d1), d2 = check(c, RULES.d2);
  assert.equal(d1.total, 16); assert.equal(d1.ok, true, d1.short.join("; ")); assert.equal(d1.gpa, 3);
  assert.equal(d1.tenSeven!.ok, true); assert.equal(d1.lab, true);
  assert.equal(d2.ok, true, d2.short.join("; "));
});

test("ungraded courses count only as planned", () => {
  const c = starter(id);
  assert.equal(check(c, RULES.d1).total, 0);
  assert.equal(check(c, RULES.d1, true).ok, true);
});

test("missing English and a low GPA are named", () => {
  const c = graded("D").filter((x) => x.name !== "English 12");
  const d1 = check(c, RULES.d1);
  assert.ok(d1.short.some((s) => /^English: 1 more$/.test(s)), d1.short.join("; "));
  assert.ok(d1.short.some((s) => /Core GPA 1\.00 is below 2\.3/.test(s)));
});

test("Division I 10/7: too little done before senior year", () => {
  const c = graded("A").map((x) => (x.subj === "math" || x.subj === "sci" ? { ...x, year: 12 as const } : x));
  const d1 = check(c, RULES.d1);
  assert.equal(d1.tenSeven!.ok, false); assert.ok(d1.short.some((s) => s.startsWith("10/7")));
  assert.equal(check(c, RULES.d2).tenSeven, undefined, "Division II has no 10/7 rule");
});

test("extra math spills into the English/math/science and additional areas, best grades used for GPA", () => {
  const c: Course[] = [...graded("A"), { id: id(), name: "Calculus", subj: "math", year: 12, credit: 1, grade: "F" }];
  assert.equal(check(c, RULES.d1).gpa, 4, "an extra F isn't needed, so it doesn't count");
});

test("NAIA: 2.3 alone, or two of three", () => {
  assert.equal(naia({ gpa: 2.5 }).ok, true);
  assert.equal(naia({ gpa: 2.1, topHalf: true }).ok, true);
  assert.equal(naia({ gpa: 2.1, topHalf: false, act: 17 }).ok, false);
  assert.equal(naia({ gpa: 2.1 }).ok, null, "not enough to tell yet");
  assert.equal(naia({ gpa: 1.8, sat: 1000, topHalf: true }).ok, true);
});
