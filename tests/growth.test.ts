import { test } from "node:test";
import assert from "node:assert/strict";
import { applicationText, summarize, GrowthWeek } from "../src/features/admin/growthData";

const wk = (i: number, active: number, prev: number, kept: number): GrowthWeek => ({ week: "2026-10-" + String(i + 1).padStart(2, "0"), active, prev, kept, matches: active * 2, newTeams: 1, newUsers: 3, followers: 10, posts: 1, helperLinks: 2 });

test("growth compares the last full week with four weeks earlier, and averages retention over four weeks", () => {
  const weeks = [wk(0, 10, 0, 0), wk(1, 12, 10, 8), wk(2, 15, 12, 10), wk(3, 18, 15, 12), wk(4, 20, 18, 15), wk(5, 3, 20, 2)];
  const s = summarize(weeks, 400, 30);
  assert.equal(s.active, 20); assert.equal(s.activeBefore, 10); assert.equal(s.growth, 1);
  assert.ok(Math.abs(s.weekly! - (Math.pow(2, 0.25) - 1)) < 1e-9);
  assert.equal(s.retention, (8 + 10 + 12 + 15) / (10 + 12 + 15 + 18));
  assert.equal(s.matches4, (12 + 15 + 18 + 20) * 2);
  const txt = applicationText(s);
  assert.match(txt, /^20 teams were active last week .* up 100% from 10 four weeks earlier \(19% a week\)\./);
  assert.match(txt, /82% of active teams came back/); assert.match(txt, /400 family phones/);
});

test("no history yet: no made-up percentages", () => {
  const s = summarize([wk(0, 0, 0, 0), wk(1, 2, 0, 0)], 0, 2);
  assert.equal(s.growth, null); assert.equal(s.retention, null);
  assert.ok(!/NaN|Infinity|null/.test(applicationText(s)));
});
