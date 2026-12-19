import { test } from "node:test";
import assert from "node:assert/strict";
import { rowProblem } from "../src/features/team/TypeBoxScore";
import { matchEvents, parseSetScores } from "../src/import/statsImport";
import { aggregate, replay } from "../src/sports/volleyball/engine";

test("typed box score: attempts must cover kills and errors; blank attempts are fine", () => {
  assert.equal(rowProblem({ K: 5, AE: 2, TA: 6 }), "attempts (6) are fewer than kills plus errors (7)");
  assert.equal(rowProblem({ K: 5, AE: 2 }), null);
  assert.equal(rowProblem({ K: 5, AE: 2, TA: 20 }), null);
});

test("typed box score: totals come through exactly, spread over the sets, with the set scores", () => {
  const lines = [
    { num: "7", first: "Maya", last: "C", pos: "OH", v: { K: 11, AE: 3, TA: 30, SA: 2, SE: 1, D: 9, BS: 1, BA: 2 } },
    { num: "1", first: "Ava", last: "R", pos: "S", v: { AST: 27, D: 4, TA: 0 } },
  ];
  const ids = new Map<any, string>([[lines[0], "maya"], [lines[1], "ava"]]);
  const ev = matchEvents({ opp: "Buchanan", date: "2026-12-18", scores: parseSetScores("25-20, 22-25, 15-11"), season: false, lines }, (l) => ids.get(l) || null, new Set());
  const R = replay(ev.map((e, i) => ({ id: "e" + i, ts: i, ...e })) as any, { bestOf: 3 }), A = aggregate(R.sets);
  const m = A.ps.maya, a = A.ps.ava;
  assert.deepEqual([m.K, m.AE, m.TA, m.SA, m.D, m.BS, m.BA], [11, 3, 30, 2, 9, 1, 2]);
  assert.equal(a.AST, 27); assert.equal(a.D, 4);
  assert.deepEqual(R.sets.map((s) => [s.us, s.them]), [[25, 20], [22, 25], [15, 11]]);
});

test("typed box score: pass ratings come through as a pass average", () => {
  const lines = [{ num: "3", first: "Lily", last: "T", pos: "L", v: { R3: 6, R2: 3, R1: 1, R0: 1 } }];
  const ev = matchEvents({ opp: "X", date: "2026-12-18", scores: parseSetScores("25-20, 25-22"), season: false, lines }, () => "lily", new Set());
  const A = aggregate(replay(ev.map((e, i) => ({ id: "e" + i, ts: i, ...e })) as any, { bestOf: 3 }).sets);
  assert.equal(A.ps.lily.R, 11); assert.equal(A.ps.lily.RS, 6 * 3 + 3 * 2 + 1); assert.equal(A.ps.lily.P0, 1);
});

import { blankSheetHtml, BOX_COLS } from "../src/features/team/TypeBoxScore";
test("blank paper sheet: every player, every column, names escaped, spare rows", () => {
  const h = blankSheetHtml("Lakeside <16s>", [{ num: "7", first: "Maya", last: "Chen", pos: "OH" }, { num: "1", first: "Ava", last: "R&D", pos: "S" }]);
  assert.ok(h.includes("Lakeside &lt;16s&gt; box score") && h.includes("#7 Maya Chen") && h.includes("Ava R&amp;D"));
  for (const [, l] of BOX_COLS) assert.ok(h.includes(`>${l}</th>`), l);
  assert.equal((h.match(/<tr><td/g) || []).length, 4, "two players plus two blank rows");
});
