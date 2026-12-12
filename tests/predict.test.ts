import { test } from "node:test";
import assert from "node:assert/strict";
import { matchChance, predict, ratesFor, setChance, simulateSets } from "../src/sports/volleyball/predict";
import { setWin } from "../src/sports/volleyball/winprob";

const agg = (rot: Record<number, { sw: number; sn: number; rw: number; rn: number }>) => ({ rot: Object.fromEntries([1, 2, 3, 4, 5, 6].map((r) => [r, { w: 0, l: 0, ...(rot[r] || { sw: 0, sn: 0, rw: 0, rn: 0 }) }])) }) as any;

test("with the same rates in every rotation, the exact set chance matches the plain rally-scoring formula", () => {
  const R = { serve: Array(6).fill(0.45), recv: Array(6).fill(0.6), n: 0, vsN: 0 };
  for (const first of ["us", "them"] as const) assert.ok(Math.abs(setChance(R, 1, first) - setWin(0, 0, first, { usServe: 0.45, usRecv: 0.6 })) < 0.002);
  assert.ok(Math.abs(setChance(R, 3, "us") - setChance(R, 1, "us")) < 1e-9, "the starting rotation can't matter when they're all the same");
});

test("the simulation agrees with the exact chance (that's the point of working it out exactly)", () => {
  const R = { serve: [0.5, 0.35, 0.45, 0.4, 0.5, 0.3], recv: [0.65, 0.5, 0.6, 0.55, 0.7, 0.5], n: 0, vsN: 0 };
  const exact = (setChance(R, 2, "us") + setChance(R, 2, "them")) / 2, sim = simulateSets(R, 2, 20000, 25, 3).win;
  assert.ok(Math.abs(exact - sim) < 0.015, `${exact} vs ${sim}`);
});

test("a strong rotation and a weak one: the best start is the one that spends the most rallies in the good rotations", () => {
  const season = agg({ 1: { sw: 30, sn: 60, rw: 50, rn: 60 }, 2: { sw: 20, sn: 60, rw: 30, rn: 60 }, 3: { sw: 25, sn: 60, rw: 35, rn: 60 }, 4: { sw: 28, sn: 60, rw: 38, rn: 60 }, 5: { sw: 27, sn: 60, rw: 36, rn: 60 }, 6: { sw: 29, sn: 60, rw: 40, rn: 60 } });
  const p = predict(season, null, { bestOf: 3 });
  assert.equal(p.byStart.length, 6);
  assert.notEqual(p.best, p.worst);
  assert.ok(p.byStart.every((x) => x.match > 0 && x.match < 1));
  const R = p.rates; assert.ok(R.recv[0] > R.recv[1], "rotation 1 sides out better than 2");
});

test("results against this opponent shift the rates, a little for one match and more with more matches", () => {
  const season = agg(Object.fromEntries([1, 2, 3, 4, 5, 6].map((r) => [r, { sw: 25, sn: 60, rw: 36, rn: 60 }])));
  const bad1 = agg(Object.fromEntries([1, 2, 3, 4, 5, 6].map((r) => [r, { sw: 2, sn: 8, rw: 3, rn: 8 }])));
  const bad5 = agg(Object.fromEntries([1, 2, 3, 4, 5, 6].map((r) => [r, { sw: 10, sn: 40, rw: 15, rn: 40 }])));
  const base = ratesFor(season).recv[0], one = ratesFor(season, bad1).recv[0], five = ratesFor(season, bad5).recv[0];
  assert.ok(base > one && one > five, `${base} ${one} ${five}`);
  assert.ok(matchChance(ratesFor(season, bad5), 1) < matchChance(ratesFor(season), 1));
});
