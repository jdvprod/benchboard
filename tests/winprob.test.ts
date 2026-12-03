import { test } from "node:test";
import assert from "node:assert/strict";
import { biggestSwings, matchWin, ratesFrom, setWin, winAdded, winSeries } from "../src/sports/volleyball/winprob";

// a seeded random number generator, so the simulation is the same every run
const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
function simSet(us: number, them: number, serve: "us" | "them", A: number, B: number, to: number, rnd: () => number, cap: number | null = null) {
  for (;;) {
    if (cap && us >= cap) return 1; if (cap && them >= cap) return 0;
    if (us >= to && us - them >= 2) return 1; if (them >= to && them - us >= 2) return 0;
    const p = serve === "us" ? A : B; if (rnd() < p) { us++; serve = "us"; } else { them++; serve = "them"; }
  }
}

test("win probability: even teams are a coin flip, and serving first is worth a little less than receiving", () => {
  const r = { usServe: 0.42, usRecv: 0.58 };
  const a = setWin(0, 0, "us", r), b = setWin(0, 0, "them", r);
  assert.ok(Math.abs(a + b - 1) < 1e-9, `${a} + ${b}`);
  assert.ok(a < 0.5 && a > 0.45, String(a)); // the server has the worse of the first rally
  assert.ok(Math.abs(setWin(24, 24, "us", r) + setWin(24, 24, "them", r) - 1) < 1e-9);
});

test("win probability: matches a simulation, at deuce, late in a set and with a cap", () => {
  const rnd = rng(7), A = 0.45, B = 0.62, N = 40000;
  for (const [us, them, s, to, cap] of [[20, 22, "them", 25, null], [24, 24, "us", 25, null], [27, 28, "them", 25, null], [10, 12, "us", 15, null], [24, 25, "us", 25, 27]] as const) {
    let w = 0; for (let i = 0; i < N; i++) w += simSet(us, them, s, A, B, to, rnd, cap);
    const exact = setWin(us, them, s, { usServe: A, usRecv: B }, to, cap);
    assert.ok(Math.abs(exact - w / N) < 0.012, `${us}-${them} ${s}: exact ${exact.toFixed(3)} sim ${(w / N).toFixed(3)}`);
  }
});

test("win probability: the match from sets won", () => {
  const even = { usServe: 0.42, usRecv: 0.58 };
  assert.ok(Math.abs(matchWin(0, 0, null, 3, even) - 0.5) < 1e-9);
  assert.ok(Math.abs(matchWin(2, 0, null, 3, even) - 0.875) < 1e-9); // win any one of three coin flips
  assert.equal(matchWin(3, 1, null, 3, even), 1);
  assert.ok(matchWin(1, 1, 0.9, 2, even) > 0.89);
});

test("win probability: a match rally by rally ends at the result, and the big swings are late", () => {
  // set 1: we win 25-20; set 2: tied late, they win 26-24 (best of 3)
  const rallies = (seq: string, first: "us" | "them") => { let srv = first, us = 0, them = 0; return [...seq].map((ch) => { const w = ch === "u" ? "us" : "them"; const r = { w, server: srv, us, them } as any; if (w === "us") us++; else them++; srv = w; return r; }); };
  const mk = (n: number, seq: string, first: "us" | "them") => { const r = rallies(seq, first); const us = r.filter((x: any) => x.w === "us").length, them = r.length - us; return { n, rallies: r, us, them, target: 25, over: true, winner: us > them ? "us" : "them", serve: first } as any; };
  const a = "u".repeat(25) + "t".repeat(20); // 25-20
  const set1 = mk(1, a.split("").sort(() => 0).join(""), "us");
  const b = "ut".repeat(24) + "tt"; // 24-26
  const set2 = mk(2, b, "them");
  const set3 = { ...mk(3, "uuuuuuuuuuuuuuu", "us"), target: 15 }; // 15-0
  const R = { sets: [set1, set2, set3], cur: set3, log: [], wonUs: 2, wonThem: 1, need: 2, matchOver: true, firstTs: 0 } as any;
  const W = winSeries(R, { bestOf: 3 });
  assert.equal(W.pts.length, 45 + 50 + 15);
  assert.equal(W.pts[W.pts.length - 1].pMatch, 1);
  assert.equal(W.now.pMatch, 1);
  const s2end = W.pts.filter((p) => p.set === 2).pop()!; assert.equal(s2end.pSet, 0);
  // the biggest swing in set 2 is at the end (losing a set that was tied late)
  const big = biggestSwings(W.pts.filter((p) => p.set === 2), 1)[0]; assert.ok(big.us + big.them >= 46, `${big.us}-${big.them}`);
  assert.ok(ratesFrom({ usSrvN: 0, usSrvW: 0, themSrvN: 0, themSrvW: 0 }).usRecv === 0.58);
});

test("win chance added: the kill that wins a tight set is worth more than an early one, and an error counts against", () => {
  // best of 3; set 1 tied at 24, our hitter H kills twice to win it; early on, H also kills at 1-0; E errs at 24-24 of set 2
  const R2 = (seq: [string, string | null][], first: "us" | "them") => { let srv = first, us = 0, them = 0; return seq.map(([w, p]) => { const r = { w: w === "u" ? "us" : "them", server: srv, us, them, p, end: w === "u" ? "K" : "AE", onCourt: ["H", "E"] } as any; if (r.w === "us") us++; else them++; srv = r.w; return r; }); };
  const set1: [string, string | null][] = [["u", "H"], ...Array.from({ length: 47 }, (_, i): [string, string | null] => [i % 2 ? "u" : "t", null]), ["u", "H"], ["u", "H"]];
  const mk = (n: number, rs: any[], first: "us" | "them") => { const us = rs.filter((x) => x.w === "us").length, them = rs.length - us; return { n, rallies: rs, us, them, target: 25, over: true, winner: us > them ? "us" : "them", serve: first } as any; };
  const s1 = mk(1, R2(set1, "us"), "us");
  const set2: [string, string | null][] = [...Array.from({ length: 48 }, (_, i): [string, string | null] => [i % 2 ? "t" : "u", null]), ["t", "E"], ["t", null]];
  const s2 = mk(2, R2(set2, "them"), "them");
  const s3 = { ...mk(3, R2(Array.from({ length: 15 }, (): [string, string | null] => ["u", null]), "us"), "us"), target: 15 };
  const R = { sets: [s1, s2, s3], cur: s3, log: [], wonUs: 2, wonThem: 1, need: 2, matchOver: true, firstTs: 0 } as any;
  const { by, plays } = winAdded([{ R, bestOf: 3 }]);
  const H = by.get("H")!, E = by.get("E")!;
  assert.ok(H.plays > 0.15, `H ${H.plays}`); assert.ok(E.plays < -0.05, `E ${E.plays}`);
  assert.equal(H.nPlays, 3); assert.ok(H.best && H.best.us + H.best.them >= 49, "her best play is the set winner");
  assert.ok(Math.abs(plays[0].swing) >= Math.abs(plays[plays.length - 1].swing));
  assert.ok(H.nCourt === 115 && Math.abs(H.court - E.court) < 1e-9, "both on court for every rally");
});
