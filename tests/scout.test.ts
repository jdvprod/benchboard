import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScoutQuery, scoutLine, scoutNumbers, scoutTotals } from "../src/film/scout";

const film = (evs: [string, any][]) => ({ id: "f", date: "2026-11-01", vs: "X", video: "", at: 0, evs: evs.map(([n, t], i) => ({ id: "e" + i, vt: i, n, t })) });

test("scouting totals rank the most dangerous players first, across films", () => {
  const T = scoutTotals([film([["12", "K"], ["12", "K"], ["4", "SA"], ["7", "AE"], ["12", "AE"]]), film([["4", "K"], ["4", "B"], ["", "E"]])]);
  assert.deepEqual(T.map((x) => x.n), ["4", "12", "7", "?"]);
  assert.equal(T[1].K, 2); assert.equal(T[1].AE, 1);
  assert.equal(scoutLine(T[1]), "2 kills, 1 error");
  assert.equal(scoutLine(T[0]), "1 kill, 1 ace, 1 block");
});

test("number buttons come from the roster and from numbers already used", () => {
  assert.deepEqual(scoutNumbers({ "9": {}, "2": {} }, [film([["14", "K"], ["2", "D"]])]), ["2", "9", "14"]);
});

import { scoutByPass } from "../src/film/scout";
test("scouting: the ball before the swing, in words and in totals", () => {
  const q = parseScoutQuery("every attack by #12 off a bad pass");
  assert.deepEqual([q.codes, q.nums, q.pass], [["K", "TA", "AE"], ["12"], "bad"]); assert.match(q.label, /#12's attacks off a bad pass/);
  assert.equal(parseScoutQuery("#7 kills off a 3 pass").pass, "good"); assert.deepEqual(parseScoutQuery("#7 kills off a 3 pass").nums, ["7"], "the 3 is the pass, not a jersey");
  assert.equal(parseScoutQuery("#7 in transition").pass, "tr"); assert.deepEqual(parseScoutQuery("aces off a bad pass").codes, ["K", "TA", "AE"], "only attacks have a pass before them");
  assert.equal(parseScoutQuery("every attack by #12").pass, undefined);
  const f: any = { evs: [{ n: "12", t: "K", pass: "bad" }, { n: "12", t: "AE", pass: "good" }, { n: "12", t: "TA", pass: "good" }, { n: "12", t: "K" }, { n: "7", t: "SA", pass: "bad" }] };
  const m = scoutByPass([f]);
  assert.deepEqual(m.get("12"), { good: { K: 0, E: 1, TA: 2 }, bad: { K: 1, E: 0, TA: 1 }, tr: { K: 0, E: 0, TA: 0 } });
  assert.equal(m.has("7"), false, "a serve never has a pass before it");
});
