import { test } from "node:test";
import assert from "node:assert/strict";
import { selfScout } from "../src/sports/volleyball/selfScout";

const stat = (o: Record<string, number>) => new Proxy(o, { get: (t, k) => (typeof k === "string" ? t[k] ?? 0 : undefined) }) as any;
const rot = () => Object.fromEntries([1, 2, 3, 4, 5, 6].map((r) => [r, { w: 0, l: 0, rw: 6, rn: 10, sw: 0, sn: 0 }]));
const nm = (id: string) => ({ a: "Maya", b: "Ava", c: "Nia" } as any)[id] || id;
const base = (x: any = {}) => ({ ps: {}, T: stat({}), rot: rot(), so: { w: 36, n: 60 }, ctx: {}, atkRot: {}, locs: [], srv: {}, ...x }) as any;

test("self-scout: the passer they'll serve, the weak rotation, the predictable bail-out set", () => {
  const A = base({
    ps: { a: stat({ R: 20, RS: 32 }), b: stat({ R: 25, RS: 55 }), c: stat({ R: 15, RS: 33 }) },
    ctx: { P1: { team: {}, p: { b: { K: 3, E: 2, TA: 9 }, c: { K: 1, E: 1, TA: 3 } } }, OTH: { team: {}, p: { b: { K: 1, E: 1, TA: 4 } } } },
  });
  A.rot[4] = { w: 0, l: 0, rw: 3, rn: 10, sw: 0, sn: 0 };
  const f = selfScout(A, nm), t = f.map((x) => x.title);
  assert.ok(t.includes("They'll serve Maya"), t.join(" | "));
  assert.match(f.find((x) => x.key === "serve")!.text, /Maya passes 1\.60 on 20 serves; the rest of the team passes 2\.20/);
  assert.ok(t.includes("Rotation 4 is where they'll go for runs"));
  assert.match(f.find((x) => x.key === "oos")!.text, /81% of your swings go to Ava \(13 of 16\)/);
});

test("self-scout: one hitter per rotation, a go-to shot, missed serves", () => {
  const locs = [...Array(9)].map(() => ({ t: "K", p: "b", x: 1, y: 2 })).concat([...Array(3)].map(() => ({ t: "TA", p: "b", x: 5, y: 7 }))) as any[];
  const A = base({ atkRot: { 3: { b: { K: 5, E: 1, TA: 9 }, c: { K: 1, E: 0, TA: 3 } } }, locs, T: stat({ SE: 8, SA: 2 }), srv: { a: { n: 20, w: 10, best: 3 }, b: { n: 20, w: 9, best: 2 } } });
  const f = selfScout(A, nm), t = f.map((x) => x.title);
  assert.ok(t.includes("Rotation 3: Ava takes most of the swings"), t.join(" | "));
  assert.match(f.find((x) => x.key === "spotb")!.text, /75% of Ava's charted swings land in zone 1 \(9 of 12\)/);
  assert.match(f.find((x) => x.key === "se")!.text, /20% of serves miss \(8 of 40\)/);
});

test("self-scout: nothing when it's balanced or there's too little", () => {
  assert.deepEqual(selfScout(base({ ps: { a: stat({ R: 5, RS: 5 }) } }), nm), []);
});
