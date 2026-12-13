import { test } from "node:test";
import assert from "node:assert/strict";
import { leaderboard } from "../src/features/practice/leaderboards";

test("challenge leaderboard: bests ranked, a new personal best flagged, times rank lowest first", () => {
  const c = { id: "c", name: "Serves in a row", unit: "in a row", better: "high" as const, entries: [
    { p: "a", v: 6, d: "2026-12-01" }, { p: "a", v: 9, d: "2026-12-08" },
    { p: "b", v: 12, d: "2026-12-01" }, { p: "b", v: 7, d: "2026-12-08" }, { p: "c", v: 3, d: "2026-12-08" } ] };
  const R = leaderboard(c);
  assert.deepEqual(R.map((r) => [r.p, r.best]), [["b", 12], ["a", 9], ["c", 3]]);
  assert.equal(R.find((r) => r.p === "a")!.pb, true); assert.equal(R.find((r) => r.p === "b")!.pb, false);
  assert.equal(R.find((r) => r.p === "c")!.pb, false, "a first try isn't a 'new' best");
  const t = leaderboard({ ...c, better: "low", entries: [{ p: "a", v: 31.2, d: "x" }, { p: "b", v: 29.8, d: "x" }] });
  assert.deepEqual(t.map((r) => r.p), ["b", "a"]);
});
