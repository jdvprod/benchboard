import { test } from "node:test";
import assert from "node:assert/strict";
import { deciding, matchOver, minus, newQS, nextSet, point, pointFor, resultLine, setWinner, timeout, won } from "../src/live/scoreRules";

const run = (s: ReturnType<typeof newQS>, seq: string) => [...seq].reduce((x, c) => point(x, c === "a" ? 0 : 1), s);

test("quick scoreboard: rally scoring to 25, win by two, serve follows the point", () => {
  let s = run(newQS(), "a".repeat(24) + "b".repeat(24));
  assert.equal(setWinner(s), null); assert.equal(s.serve, 1);
  assert.deepEqual(pointFor(s), null, "24-24: nobody's at set point");
  s = point(s, 0); assert.deepEqual(pointFor(s), { side: 0, kind: "set" });
  s = point(s, 0); assert.equal(setWinner(s), 0);
  assert.deepEqual(point(s, 1).cur, [26, 24], "no points after the set is over");
});

test("quick scoreboard: next set alternates the first serve; deciding set to 15; match over", () => {
  let s = nextSet(run(newQS({ a: "Clovis", b: "Buchanan" }), "a".repeat(25)));
  assert.deepEqual(s.sets, [[25, 0]]); assert.equal(s.first, 1); assert.equal(s.serve, 1);
  s = nextSet(run(s, "b".repeat(25)));
  assert.ok(deciding(s)); assert.deepEqual(won(s), [1, 1]);
  s = run(s, "a".repeat(14)); assert.deepEqual(pointFor(s), { side: 0, kind: "match" });
  s = point(s, 0); assert.equal(setWinner(s), 0);
  s = nextSet(s); assert.ok(matchOver(s)); assert.deepEqual(point(s, 1).cur, s.cur, "no points after the match");
  assert.equal(resultLine(run(nextSet(run(nextSet(run(newQS({ a: "Clovis" }), "a".repeat(25))), "b".repeat(25))), "a".repeat(15))), "Clovis 2-1 (25-0, 0-25, 15-0)");
});

test("quick scoreboard: fix a score, two timeouts a set, one-set games", () => {
  let s = run(newQS(), "aab"); s = minus(s, 1); s = minus(s, 1); assert.deepEqual(s.cur, [2, 0]);
  s = timeout(timeout(timeout(s, 0), 0), 0); assert.deepEqual(s.to_, [2, 0]);
  const one = run(newQS({ best: 1, to: 21 }), "a".repeat(21));
  assert.equal(setWinner(one), 0); assert.equal(deciding(one), false);
  assert.ok(matchOver(nextSet(one)));
});
