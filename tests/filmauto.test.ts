import { test } from "node:test";
import assert from "node:assert/strict";
import { synthRally, SIDEOUT, toCourt, Step } from "../src/film/auto/synth";
import { readRally } from "../src/film/auto/pipeline";
import { playsOf, winners, RallyRead, labelTouches, Touch } from "../src/film/auto/rally";
import { trackPeople, Det } from "../src/film/auto/tracker";
import { linkBall, dropStatic } from "../src/film/auto/ballpath";

const read = (steps: Step[], land: [number, number], seed = 7, miss = 0.08) => readRally(synthRally(steps, land, { seed, miss }).frames, toCourt);
const codes = (r: RallyRead, winner: "near" | "far", us: "near" | "far") => playsOf(winners([r, { ...r, server: winner } as RallyRead])[0], us).map((p) => p.code).join(" ");

test("a side-out rally reads touch by touch: who, which side, what", () => {
  for (const seed of [7, 11, 23, 42]) {
    const r = read(SIDEOUT, [5, 14], seed);
    assert.equal(r.touches.map((t) => t.skill).join(" "), "serve receive set attack dig set attack", `seed ${seed}`);
    assert.equal(r.touches.map((t) => t.half).join(" "), "near far far far near near near");
    assert.deepEqual(r.touches.map((t) => t.track), [1, 8, 10, 12, 4, 6, 5], "each touch goes to the player who made it");
    assert.ok(r.ballSeen > 0.8);
  }
});

test("the rally becomes plays for our side, with one point", () => {
  const r = read(SIDEOUT, [5, 14]);
  assert.equal(codes(r, "near", "near"), "SI D AST K", "near is us: serve in, dig, assist, kill");
  assert.equal(codes(r, "near", "far"), "P3 SATT TA OK", "far is us: a perfect pass, set, swing, and their kill");
});

const ACE: Step[] = [SIDEOUT[0], { who: 7, at: [4.5, 15], h: 0.7, skill: "receive", dt: 1.3 }];
test("a shanked pass is the server's ace, and the passer's 0", () => {
  const r = read(ACE, [8.5, 17.5]);
  assert.equal(r.touches.map((t) => t.skill).join(" "), "serve receive");
  assert.equal(codes(r, "near", "near"), "SA");
  assert.equal(codes(r, "near", "far"), "P0");
});

test("a serve into the net or out goes to the other side", () => {
  const r = read([SIDEOUT[0]], [4, 19.5]);
  assert.equal(codes(r, "far", "near"), "SE");
  assert.equal(codes(r, "far", "far"), "OE");
});

const BLOCKED: Step[] = [...SIDEOUT.slice(0, 6), { who: 4, at: [3.5, 8.6], h: 3.0, skill: "attack", dt: 1.0 }, { who: 10, at: [3.5, 9.4], h: 2.9, skill: "block", dt: 0.15 }];
test("a block the camera can see (deflected sideways): the blocker's point, the hitter's attack blocked", () => {
  const r = read(BLOCKED, [8.6, 5]); // deflected off to the side: a camera behind the baseline sees that (straight back toward it, barely)
  assert.equal(r.touches.slice(-2).map((t) => t.skill).join(" "), "attack block");
  assert.equal(codes(r, "far", "near"), "SI D SATT AB");
  assert.equal(codes(r, "far", "far"), "P3 SATT TA BS");
});

test("with no next serve, the winner is a guess from the last touch, and the plays say so", () => {
  const r = winners([read(SIDEOUT, [5, 14])])[0];
  assert.equal(r.winner, "near"); assert.equal(r.winnerFrom, "last-touch");
  assert.ok(playsOf(r, "near").every((p) => p.guess));
});

test("touch labels: three touches a side, then over; a quick touch at the net after an attack is a block", () => {
  const T = (t: number, half: "near" | "far", nd = 4): Touch => ({ t, x: 0, y: 0, track: null, half, netDist: nd });
  assert.equal(labelTouches([T(0, "near"), T(1, "far"), T(2, "far"), T(3, "far"), T(3.3, "near", 0.5), T(4, "near"), T(5, "near"), T(6, "near")]).map((t) => t.skill).join(" "), "serve receive set attack block dig set attack");
  // two touches and over: the second sent it over
  assert.equal(labelTouches([T(0, "near"), T(1, "far"), T(2, "far"), T(3, "near")]).map((t) => t.skill).join(" "), "serve receive attack dig");
});

test("the tracker keeps a player's identity through a faint frame and a short gap", () => {
  const frames: { t: number; dets: Det[] }[] = [];
  for (let i = 0; i < 40; i++) {
    const dets: Det[] = [{ box: [100 + i * 4, 200, 60, 160], score: i === 15 ? 0.25 : 0.9 }, { box: [400 - i * 3, 210, 60, 160], score: 0.9 }];
    frames.push({ t: i / 15, dets: i >= 22 && i < 26 ? [dets[1]] : dets }); // the first one is hidden for 4 frames
  }
  const tr = trackPeople(frames);
  assert.equal(tr.length, 2);
  assert.ok(tr[0].pts.length >= 35 && tr[1].pts.length === 40);
});

test("the ball path ignores a ball in the cart and fills short gaps", () => {
  const frames = Array.from({ length: 30 }, (_, i) => ({ t: i / 30, c: [{ x: 50, y: 50, r: 6, s: 0.9 }, ...(i % 7 === 3 ? [] : [{ x: 300 + i * 10, y: 400 - 20 * i + 0.7 * i * i, r: 6, s: 0.6 }])] }));
  assert.equal(dropStatic(frames).every((f) => f.c.every((c) => c.x !== 50)), true);
  const p = linkBall(frames, { maxSpeed: 3000 });
  assert.ok(p.every((q) => q && q.x >= 300), "the moving ball every frame, gaps filled");
  assert.ok(p.some((q) => q?.filled));
});

import { setsOf, toEvents } from "../src/film/auto/toEvents";
import { replay } from "../src/sports/volleyball/engine";
test("film rallies become match events the stats engine scores", () => {
  const r1 = read(SIDEOUT, [5, 14], 7), r2 = read(ACE, [8.5, 17.5], 11);
  // two rallies in set 1 (near serves twice), then a long break: set 2, sides switched
  const a = { ...r1, start: 10, end: 18 }, b = { ...r2, start: 40, end: 44, server: "near" as const }, c = { ...r1, start: 400, end: 408, server: "far" as const };
  winners([a, b, c]);
  assert.deepEqual(setsOf([a, b, c], "near").map((s) => `${s.set}${s.us}`), ["1near", "1near", "2far"]);
  let n = 0;
  const evs = toEvents([a, b, c], "near", (ri, pi) => (ri === 0 && pi === 3 ? "p7" : null), () => true, { id: () => "e" + n++, base: 1_000_000 });
  assert.equal(evs.filter((e) => e.t === "NS").length, 2, "a new set where the long break is");
  const R = replay(evs);
  assert.equal(R.sets[0].us + "-" + R.sets[0].them, "2-0", "set 1: our kill, our ace");
  assert.equal((evs.filter((e) => e.t === "NS")[1] as any).serve, "us", "set 2 starts with us serving, now from the far side");
  assert.ok(evs.every((e) => e.t === "NS" || typeof (e as any).vt === "number"), "every play has its video time for clips");
  assert.equal((evs.find((e) => e.t === "K") as any).p, "p7");
});

test("a quick look finds where the ball is in play: close sightings make one stretch, a lone glimpse is dropped", async () => {
  const { playSpans } = await import("../src/film/auto/pipeline");
  assert.deepEqual(playSpans([10, 10.5, 12, 14, 30, 50, 50.5, 51]), [{ start: 7.5, end: 15.5 }, { start: 47.5, end: 52.5 }]);
});

test("jersey numbers: our players' biggest looks, a majority vote per player, and tiles laid out on sheets", async () => {
  const { shotsFor, voteNumbers, layout, PER_SHEET } = await import("../src/film/auto/jerseys");
  const box = (h: number): [number, number, number, number] => [100, 100, h / 2, h];
  const tracks = [{ id: 1, pts: [{ t: 1, box: box(100), score: 1 }, { t: 1.2, box: box(180), score: 1 }, { t: 2, box: box(170), score: 1 }, { t: 2.1, box: box(175), score: 1, guess: true }] }, { id: 2, pts: [{ t: 1, box: box(90), score: 1 }] }];
  const rally: any = { start: 0, end: 5, touches: [{ t: 1.2, half: "near", track: 1 }, { t: 1.5, half: "far", track: 2 }, { t: 2, half: "near", track: 1 }], server: null, winner: null, winnerFrom: null, tracks };
  const shots = shotsFor([rally], () => "near");
  assert.deepEqual(shots.map((s) => [s.key, s.t]), [["0:1", 1.2], ["0:1", 2]]); // their player is skipped; the guessed box too
  assert.deepEqual([...voteNumbers(shots, ["#7", "7"])], [["0:1", "7"]]);
  assert.equal(voteNumbers(shots, ["7", "1"]).size, 0); // they disagree: no guess
  assert.deepEqual([...voteNumbers(shots, [null, "07"])], [["0:1", "7"]]);
  const L = layout(PER_SHEET * 5);
  assert.equal(L[PER_SHEET].sheet, 1); assert.equal(L[PER_SHEET * 4].label, 1); assert.equal(L[PER_SHEET * 4 - 1].label, PER_SHEET * 4);
});

test("the touch that won the point: the winner's last attack, serve or block; none when the loser erred", async () => {
  const { scoringTouch } = await import("../src/film/auto/toEvents");
  const T = (half: "near" | "far", skill: any) => ({ t: 0, x: 0, y: 0, track: null, netDist: null, half, skill });
  assert.equal(scoringTouch({ winner: "near", touches: [T("near", "serve"), T("far", "receive"), T("far", "set"), T("far", "attack"), T("near", "dig"), T("near", "set"), T("near", "attack"), T("far", "dig")] }), 6); // a kill through their dig
  assert.equal(scoringTouch({ winner: "far", touches: [T("far", "serve"), T("near", "receive")] }), 0); // an ace
  assert.equal(scoringTouch({ winner: "near", touches: [T("near", "serve"), T("far", "receive"), T("far", "set"), T("far", "attack"), T("near", "dig")] }), -1); // our dig was our last touch: the point came from their error
  assert.equal(scoringTouch({ winner: null, touches: [T("near", "serve")] }), -1);
});

test("film plays carry where the ball went, on the app's court, so the court charts fill in from film", async () => {
  const { landing, toAppCourt } = await import("../src/film/auto/toEvents");
  // camera behind our baseline: our right-back corner (zone 1) is near-right; theirs is far-left
  assert.deepEqual(toAppCourt([8, 1], "near"), [8, 17]);
  assert.deepEqual(toAppCourt([1, 17], "near"), [1, 17 - 16]);
  assert.deepEqual(toAppCourt([1, 17], "far"), [8, 17]); // we're on the far side this set: our zone 1 is the camera's left
  const T = (half: "near" | "far", skill: any, at: [number, number]) => ({ t: 0, x: 0, y: 0, track: 1, half, netDist: 1, skill, at });
  const r = { touches: [T("near", "serve", [7, -0.5]), T("far", "receive", [2, 15]), T("far", "set", [4, 10]), T("far", "attack", [7, 10]), T("near", "block", [2, 8.5]), T("near", "dig", [6, 3])] };
  assert.deepEqual(landing(r, { code: "SI", touch: 0 }, "near"), [2, 3], "our serve went to their passer");
  assert.deepEqual(landing(r, { code: "D", touch: 5 }, "near"), [6, 15], "our dig: where our digger stood");
  assert.equal(landing({ touches: [T("near", "serve", [7, -0.5])] }, { code: "SA", touch: 0 }, "near"), null, "an ace nobody touched");
  assert.deepEqual(landing(r, { code: "OK", touch: 3 }, "near"), [6, 15], "their swing: past our block, to our digger");
});

test("attack and serve lines go from where the ball was played to where the other side played it; set tempo per hitter", async () => {
  const { linesOf, setTempo } = await import("../src/film/lines");
  const T = (t: number, s: any, h: "us" | "them", c: [number, number], extra: object = {}) => ({ t, s, h, r: 0, c, n: 1, ...extra });
  const touches = [T(1, "serve", "them", [7, -0.5]), T(2, "receive", "us", [2, 15]), T(3, "set", "us", [6, 9.6]), T(3.8, "attack", "us", [1, 10], { p: "maya" }), T(4, "block", "them", [1, 8.6]), T(4.6, "dig", "them", [5, 4]), T(5.5, "set", "them", [4, 8.5]), T(6.4, "attack", "them", [8, 8], { w: true }),
    { t: 20, s: "serve" as const, h: "us" as const, r: 1, c: [2, 18.5] as [number, number], n: 2 }];
  const a = linesOf(touches, "attack", { side: "both" });
  assert.deepEqual(a.map((l) => [l.h, l.to]), [["us", [5, 4]]], "past their block to their digger; their kill went untouched: no line");
  assert.deepEqual(linesOf(touches, "serve", { side: "them" }).map((l) => l.to), [[2, 15]]);
  assert.equal(linesOf(touches, "serve", { side: "us" }).length, 0, "our serve in set 2: nobody played it");
  assert.equal(linesOf(touches, "attack", { who: "zoe" }).length, 0);
  assert.deepEqual(setTempo(touches, "us"), [{ p: "maya", swings: 1, avg: 0.8, kills: 0, fb: 1, fbk: 0, tr: 0, trk: 0 }], "off our pass: first ball");
  assert.deepEqual(setTempo(touches, "them"), [{ p: "", swings: 1, avg: 0.9, kills: 1, fb: 0, fbk: 0, tr: 1, trk: 1 }], "off their dig: a transition kill");
});
