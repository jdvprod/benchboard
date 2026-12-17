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
