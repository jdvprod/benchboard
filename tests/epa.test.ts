import { test } from "node:test";
import assert from "node:assert/strict";
import { fmtPts, pointsAdded, rallies } from "../src/sports/volleyball/epa";

let n = 0;
const st = (t: string, p: string | null, w: "us" | "them" | null = null) => ({ id: "e" + n++, set: 1, kind: "stat" as const, t: t as any, ...(p ? { p } : {}), w, us: 0, them: 0 });
const log = [
  st("SI", "srv"), st("D", "lib"), st("K", "oh", "us"),
  st("P3", "lib"), st("K", "oh", "us"),
  st("P1", "lib"), st("TA", "oh"), st("OK", null, "them"),
  st("SA", "srv", "us"),
  st("SE", "srv", "them"),
  st("P0", "lib", "them"),
  st("P2", "lib"), st("AE", "oh", "them"),
];

test("points added: rallies split at the point, every touch valued", () => {
  assert.equal(rallies(log).length, 7);
  const E = pointsAdded([log]);
  const srv = E.by.get("srv")!, lib = E.by.get("lib")!, oh = E.by.get("oh")!;
  assert.equal(E.touch.size, 12, "every one of our touches gets a value (the opponent kill doesn't)");
  assert.ok(E.touch.get(log[0].id)!.skill === "serve");
  // an ace is worth more than a serve in, which is worth more than an error
  const v = (i: number) => E.touch.get(log[i].id)!.v;
  assert.ok(v(8) > v(0) && v(0) > v(9));
  assert.ok(v(8) > 0 && v(9) < 0);
  // a 3 pass is worth more than a 2, a 2 more than a 1, and a reception error costs the most
  assert.ok(v(3) > v(11) && v(11) > v(5) && v(5) > v(10));
  // kills add, errors cost, a dig adds
  assert.ok(v(2) > 0 && v(12) < 0 && v(1) > 0);
  assert.ok(srv.serve !== 0 && lib.pass !== 0 && lib.dig > 0 && oh.attack > 0);
  assert.equal(Math.round(E.team.total * 1000), Math.round([...E.by.values()].reduce((a, x) => a + x.total, 0) * 1000));
  assert.ok(E.rates.pass.P3 > E.rates.pass.P1, "rates stay in order with little data, thanks to the priors");
});

test("points added: a new set starts a new rally; formatting", () => {
  const L = [st("SI", "a"), { id: "s2", set: 2, kind: "set" as const, serve: "us" as const }, st("SA", "a", "us")];
  assert.equal(rallies(L).length, 1);
  assert.equal(fmtPts(1.26), "+1.3"); assert.equal(fmtPts(-0.04), "0.0"); assert.equal(fmtPts(-2.5), "−2.5");
});
