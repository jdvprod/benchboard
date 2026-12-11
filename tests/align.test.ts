import { test } from "node:test";
import assert from "node:assert/strict";
import { alignPoints, namesFromStats, pointsOf, rallyOfPlays } from "../src/film/align";
import type { LogEntry } from "../src/sports/volleyball/engine";

/** A seeded random, so a failure can be replayed. */
const rng = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

/** A match on film: rallies of 4–30 s, 8–30 s apart; each point tapped 1–9 s after its end whistle; the bench clock
 * starts at an unknown time. Some whistles are missed, some extra ones heard, and some points never tracked. */
function match(seed: number, n = 60, o: { missWhistle?: number; extra?: number; untracked?: number; cut?: boolean } = {}) {
  const r = rng(seed), rallies: { start: number; end: number }[] = [], taps: { at: number; k: number }[] = [];
  let t = 40 + r() * 30; const clock = 1_700_000_000 + r() * 1e5;
  for (let k = 0; k < n; k++) {
    const len = 4 + r() * 26; rallies.push({ start: t, end: t + len });
    if (r() >= (o.untracked ?? 0)) taps.push({ at: clock + t + len + 1 + r() * 8 + (o.cut && k >= n / 2 ? 45 : 0), k });
    t += len + 8 + r() * 22;
  }
  // what the whistle scan found: missed rallies drop out, stray whistles add short rallies in the dead time (a whistle pair the scan took for a rally)
  const found: { start: number; end: number; k: number }[] = [];
  rallies.forEach((x, k) => { if (r() >= (o.missWhistle ?? 0)) found.push({ ...x, k }); if (r() < (o.extra ?? 0)) { const st = x.end + 5 + r() * 6; found.push({ start: st, end: st + 2.5 + r() * 3, k: -1 }); }; });
  return { rallies: found, taps, clock };
}
function score(seed: number, o: Parameters<typeof match>[2] = {}) {
  const { rallies, taps } = match(seed, 60, o);
  const pair = alignPoints(taps.map((x) => x.at), rallies.map((x) => x.end));
  let right = 0, wrong = 0, none = 0;
  taps.forEach((x, i) => { const j = pair[i]; if (j < 0) none++; else if (rallies[j].k === x.k) right++; else wrong++; });
  return { right, wrong, none, n: taps.length };
}

test("tracked points pair with their whistle rallies by rhythm alone, with no clock to go on", () => {
  for (const seed of [1, 2, 3, 4, 5]) { const s = score(seed); assert.equal(s.wrong, 0, `seed ${seed}: ${JSON.stringify(s)}`); assert.ok(s.right >= s.n - 1); }
});

test("pairing survives missed whistles, stray whistles, untracked points and a break in the recording", () => {
  let right = 0, wrong = 0, n = 0;
  for (const seed of [11, 12, 13, 14, 15, 16, 17, 18]) {
    const s = score(seed, { missWhistle: 0.1, extra: 0.1, untracked: 0.1, cut: seed % 2 === 0 });
    right += s.right; wrong += s.wrong; n += s.n;
  }
  assert.ok(wrong / n < 0.03, `wrong ${wrong} of ${n}`);
  assert.ok(right / n > 0.85, `right ${right} of ${n}`);
});

test("too few points to show a rhythm pair with nothing, unless the clock agrees", () => {
  assert.deepEqual(alignPoints([100, 140], [50, 90]), [-1, -1]);
  assert.deepEqual(alignPoints([1000 + 55, 1000 + 95], [50, 90], { guess: 1000 }), [0, 1]);
});

test("every play in a tracked point gets its rally; plays statted on film go by their video time", () => {
  const L = (id: string, t: string, w: "us" | "them" | null, p?: string): LogEntry => ({ id, set: 1, kind: "stat", t: t as any, p, w, us: 0, them: 0 });
  const log: LogEntry[] = [];
  const ts = new Map<string, number>(), rallies = [] as { start: number; end: number }[];
  for (let k = 0; k < 8; k++) {
    const start = 30 + k * 35 + (k % 3) * 7, end = start + 6 + (k % 4) * 3; rallies.push({ start, end });
    log.push(L(`p${k}a`, "P2", null, "maya"), L(`p${k}b`, "K", "us", "ava"));
    ts.set(`p${k}a`, (5000 + end + 2) * 1000); ts.set(`p${k}b`, (5000 + end + 3) * 1000);
  }
  assert.equal(pointsOf(log, ts).length, 8);
  const m = rallyOfPlays(rallies, log, ts);
  assert.deepEqual(m.get("p5a"), [rallies[5].start, rallies[5].end]);
  assert.deepEqual(m.get("p5b"), [rallies[5].start, rallies[5].end]);
  // film-statted: the play tapped just after the whistle belongs to the rally that ended
  const vt = new Map([["f1", rallies[2].end + 2]]);
  assert.deepEqual(rallyOfPlays(rallies, [L("f1", "K", "us", "ava")], new Map(), vt).get("f1"), [rallies[2].start, rallies[2].end]);
});

test("the film reader's touches take names from the tapped plays of their rally, only where the counts agree", () => {
  const L = (id: string, t: string, p: string): LogEntry => ({ id, set: 1, kind: "stat", t: t as any, p, w: null, us: 0, them: 0 });
  const log = [L("a", "P3", "maya"), L("b", "D", "ava"), L("c", "D", "zoe"), L("d", "K", "ava"), L("e", "SA", "kai")];
  const R = new Map<string, [number, number]>([["a", [10, 30]], ["b", [10, 30]], ["c", [10, 30]], ["d", [10, 30]], ["e", [50, 60]]]);
  const touches = [
    { t: 12, s: "receive" as const, h: "us" as const, r: 0 }, { t: 15, s: "dig" as const, h: "us" as const, r: 0 }, { t: 16, s: "attack" as const, h: "them" as const, r: 0 },
    { t: 19, s: "dig" as const, h: "us" as const, r: 0 }, { t: 22, s: "attack" as const, h: "us" as const, r: 0, p: "coachpick" },
    { t: 51, s: "serve" as const, h: "us" as const, r: 1 }, { t: 52, s: "serve" as const, h: "us" as const, r: 1 }, // the reader saw two serves: counts disagree
  ];
  const named = namesFromStats(touches, R, log);
  assert.deepEqual(named.map((t) => t.p), ["maya", "ava", undefined, "zoe", "coachpick", undefined, undefined]);
});

test("a highlight reel takes the film reader's named kills, aces, stuff blocks and digs, unless a tracked play covers them", async () => {
  const { filmTouchClips } = await import("../src/film/clips");
  const m = { id: "m1", video: "local:m1", date: "2026-12-01", opp: "Central", touches: [
    { t: 10, s: "attack", h: "us", p: "maya", w: true as const, n: 1 }, { t: 30, s: "attack", h: "us", p: "maya" }, { t: 50, s: "dig", h: "us", p: "maya" },
    { t: 70, s: "serve", h: "us", p: "maya", w: true as const }, { t: 90, s: "attack", h: "us", p: "ava", w: true as const }, { t: 110, s: "attack", h: "us", p: "maya", w: true as const } ] };
  const have = [{ id: "m1:e1", matchId: "m1", url: "local:m1", start: 102, end: 112, label: "Kill", t: "K", date: "", opp: "" }];
  const cs = filmTouchClips(m, "maya", have as any);
  assert.deepEqual(cs.map((c) => [c.t, c.start, c.end]), [["K", 6, 12], ["D", 46, 52], ["SA", 68, 73]]);
  assert.equal(cs[0].set, 1);
});
