import { test } from "node:test";
import assert from "node:assert/strict";
import { benchAlerts } from "../src/sports/volleyball/bench";

const stat = (o: Record<string, number>) => new Proxy(o, { get: (t, k) => (typeof k === "string" ? t[k] ?? 0 : undefined) }) as any;
const rot = () => Object.fromEntries([1, 2, 3, 4, 5, 6].map((r) => [r, { w: 0, l: 0, rw: 0, rn: 0, sw: 0, sn: 0 }]));
const agg = (x: any = {}) => ({ ps: {}, T: stat({}), rot: rot(), opp: {}, ...x }) as any;
const nm = (id: string) => ({ a: "Maya", b: "Ava", c: "Nia" } as any)[id] || id;

test("bench alerts: struggling passer, hot and cold hitters, a rotation that can't side out, their best hitter", () => {
  const A = agg({
    ps: { a: stat({ R: 5, RS: 6, P0: 2 }), b: stat({ K: 5, AE: 1, TA: 9 }), c: stat({ K: 0, AE: 2, TA: 6 }) },
    T: stat({ SE: 2 }), opp: { "12": { K: 4, A: 0, E: 1, P: 0, z: { "1": 3, "5": 1 } } },
  });
  A.rot[4] = { w: 1, l: 4, rw: 1, rn: 5, sw: 0, sn: 0 };
  const t = benchAlerts(A, nm).map((a) => a.text);
  assert.ok(t.includes("Maya is passing 1.2 on 5 serves (2 aced)."), t.join(" | "));
  assert.ok(t.some((x) => x.startsWith("Ava is hot: .444 (5 kills on 9 swings)")));
  assert.ok(t.includes("Nia is hitting −.333 (0 kills, 2 errors on 6)."));
  assert.ok(t.includes("Rotation 4 is siding out 1 of 5 (20%)."));
  assert.ok(t.includes("Their #12: 4 kills, mostly to zone 1 (3)."));
  const order = benchAlerts(A, nm).map((a) => a.tone); assert.equal(order[order.length - 1], "good", "problems first, good news last");
});

test("bench alerts: quiet until there's enough to say", () => {
  assert.deepEqual(benchAlerts(agg({ ps: { a: stat({ R: 2, RS: 0 }), b: stat({ K: 3, TA: 3 }) } }), nm), []);
  assert.equal(benchAlerts(agg({ T: stat({ SE: 3 }) }), nm, { setOnly: true })[0].text, "3 missed serves this set. That's 3 free points.");
  assert.deepEqual(benchAlerts(agg({ T: stat({ SE: 3 }) }), nm), [], "over a match it takes six");
});

import { lastTime } from "../src/sports/volleyball/bench";
test("last time vs them: result, their top hitters and zones, our toughest rotation", () => {
  const A = agg({ opp: { "12": { K: 9, A: 0, E: 2, P: 0, z: { "1": 5, "6": 1 } }, "4": { K: 3, A: 1, E: 0, P: 0, z: { "4": 1 } }, "7": { K: 0, A: 2, E: 0, P: 0, z: {} } } });
  A.rot[2] = { w: 3, l: 5, rw: 2, rn: 6, sw: 0, sn: 0 }; A.rot[5] = { w: 4, l: 2, rw: 4, rn: 5, sw: 0, sn: 0 }; A.rot[3] = { w: 0, l: 3, rw: 0, rn: 3, sw: 0, sn: 0 };
  const L = lastTime([{ date: "2026-10-04", us: 1, them: 2, A }, { date: "2026-09-01", us: 2, them: 0, A: agg() }])!;
  assert.deepEqual(L.hitters, [{ who: "#12", K: 9, zone: "1" }, { who: "#4", K: 3, zone: undefined }]);
  assert.deepEqual(L.weakRot, { r: 2, rw: 2, rn: 6 }, "rotation 3 had too few receives to judge");
  assert.equal(L.us, 1); assert.equal(L.them, 2); assert.equal(L.meetings, 2);
  assert.equal(lastTime([]), null);
});

test("bench alerts: blocked more than covered, only once covers are tracked", () => {
  assert.ok(!benchAlerts(agg({ T: stat({ AB: 5 }) }), nm).some((a) => a.key === "cov"), "no covers tracked, no nagging");
  const al = benchAlerts(agg({ T: stat({ AB: 4, CV: 1 }) }), nm, { setOnly: true }).find((a) => a.key === "cov");
  assert.equal(al?.text, "Blocked 4 times this set, covered 1. Get low around the hitter.");
  assert.ok(!benchAlerts(agg({ T: stat({ AB: 3, CV: 4 }) }), nm).some((a) => a.key === "cov"), "covering well is quiet");
});
