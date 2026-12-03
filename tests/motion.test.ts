import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze, angle, heightMeters, inches } from "../src/motion/mechanics";
import { synthAttack, synthPass } from "../src/motion/synth";
import { heatColor, heatGrid } from "../src/ui/heat";
import { jumpCounts } from "../src/sports/volleyball/jumps";

test("jump height comes from hang time, at 30 and 60 fps", () => {
  for (const fps of [30, 60]) for (const flight of [0.5, 0.62]) {
    const a = analyze(synthAttack({ fps, flight }), "attack", { heightM: 1.7 });
    assert.ok(a.ok, a.reason);
    assert.ok(Math.abs(a.flight! - flight) < (fps === 30 ? 0.04 : 0.025), `fps ${fps}: flight ${a.flight} vs ${flight}`);
    assert.ok(Math.abs(a.jump! - (9.81 * flight * flight) / 8) < 0.06);
  }
});

test("an attack gets its phases in order and graded mechanics", () => {
  const a = analyze(synthAttack({ fps: 60, speed: 3.6 }), "attack", { heightM: 1.7 });
  assert.deepEqual(a.phases.map((p) => p.id), ["plant", "takeoff", "draw", "contact", "snap", "landing"]);
  const m = Object.fromEntries(a.metrics.map((x) => [x.id, x]));
  assert.equal(a.hand, "R");
  assert.equal(m["arms-back"].status, "good");
  assert.equal(m["reach"].status, "good");
  assert.equal(m["bow"].status, "good");
  assert.equal(m["lead-arm"].status, "good");
  assert.equal(m["two-feet"].status, "good");
  assert.ok(m["approach"].value! > 2 && m["approach"].value! < 6, "approach " + m["approach"].value);
  assert.ok(a.score! >= 60);
});

test("an approach going left reads the same as one going right", () => {
  const r = analyze(synthAttack({ dir: 1 }), "attack"), l = analyze(synthAttack({ dir: -1 }), "attack");
  assert.equal(r.metrics.find((m) => m.id === "in-front")!.status, l.metrics.find((m) => m.id === "in-front")!.status);
  assert.ok(Math.abs(r.jump! - l.jump!) < 0.01);
});

test("a pass: straight arms, bent knees, and standing tall gets flagged", () => {
  const good = analyze(synthPass(), "pass"), tall = analyze(synthPass({ tall: true }), "pass");
  const g = Object.fromEntries(good.metrics.map((x) => [x.id, x])), t = Object.fromEntries(tall.metrics.map((x) => [x.id, x]));
  assert.equal(g["platform"].status, "good");
  assert.equal(g["low"].status, "good");
  assert.equal(g["height"].status, "good");
  assert.equal(g["feet"].status, "good");
  assert.notEqual(t["low"].status, "good");
  assert.ok(tall.cues.length >= 1);
});

test("no jump, no player, or a short clip each give a plain reason", () => {
  assert.equal(analyze(synthPass(), "block").ok, false);
  assert.equal(analyze(synthAttack().slice(0, 4), "attack").ok, false);
  assert.equal(analyze(synthAttack().map((f) => ({ t: f.t, k: f.k.map(() => null) })), "attack").ok, false);
});

test("helpers: angles, heights and inches", () => {
  assert.equal(Math.round(angle([0, 0], [1, 0], [2, 0])!), 180);
  assert.equal(Math.round(angle([0, 0], [1, 0], [1, 1])!), 90);
  assert.ok(Math.abs(heightMeters(`5'10"`)! - 1.778) < 0.001);
  assert.equal(heightMeters("178 cm"), 1.78);
  assert.equal(heightMeters("1.65"), 1.65);
  assert.equal(heightMeters("tall"), null);
  assert.equal(inches(0.5), 20);
});

test("heat map: spots add up, peak at the pile, thermal colours", () => {
  const g = heatGrid([[2, 2], [2.1, 2], [7, 7]], 0, 0, 9, 9, 0.5, 0.7);
  let bi = 0; for (let i = 0; i < g.v.length; i++) if (g.v[i] > g.v[bi]) bi = i;
  const bx = (bi % g.w) * 0.5, by = Math.floor(bi / g.w) * 0.5;
  assert.ok(bx < 3 && by < 3);
  assert.deepEqual(heatColor(0), [0, 0, 0, 0]);
  const hot = heatColor(1), cool = heatColor(0.15);
  assert.ok(hot[0] > 200 && hot[2] < 100); assert.ok(cool[2] > cool[0]);
  assert.equal(heatGrid([], 0, 0, 9, 9).max, 0);
});

test("jumps count swings, blocks and only marked jump servers' serves", () => {
  const S = (t: string, p: string) => ({ id: t + p, set: 1, kind: "stat", t, p, w: null, us: 0, them: 0 } as any);
  const log = [S("K", "a"), S("TA", "a"), S("AE", "a"), S("BS", "b"), S("BA", "a"), S("SI", "a"), S("SI", "b"), S("D", "a")];
  const j = jumpCounts(log, new Set(["a"]));
  assert.deepEqual(j.a, { attack: 3, block: 1, serve: 1, total: 5 });
  assert.deepEqual(j.b, { attack: 0, block: 1, serve: 0, total: 1 });
});

import { follow, homography, movement, project } from "../src/motion/movement";
test("homography maps the four corners exactly and lines stay lines", () => {
  const h = homography([[100, 400], [500, 400], [600, 700], [0, 700]], [[0, 9], [9, 9], [9, 0], [0, 0]])!;
  for (const [a, b] of [[[100, 400], [0, 9]], [[600, 700], [9, 0]], [[0, 700], [0, 0]]] as const) { const p = project(h, a[0], a[1]); assert.ok(Math.abs(p[0] - b[0]) < 1e-6 && Math.abs(p[1] - b[1]) < 1e-6); }
  const m = project(h, 300, 700); assert.ok(Math.abs(m[1]) < 1e-6 && m[0] > 0 && m[0] < 9);
});

test("movement: follows the tapped player past a bystander, measures the run and finds the jump", () => {
  const S = synthAttack({ fps: 30, flight: 0.6 }), W = 9 / (1.7 / 600);
  const bystander = S[0].k.map((p) => (p ? [p[0] + 1500, p[1], p[2]] as [number, number, number] : null));
  const frames = S.map((f) => ({ t: f.t, poses: [bystander, f.k] }));
  const h = homography([[0, 900], [W, 900], [W, 1900], [0, 1900]], [[0, 0], [9, 0], [9, 1000 * 1.7 / 600], [0, 1000 * 1.7 / 600]])!;
  const tr = follow(frames, [200, 900]);
  assert.ok(tr.every((k, i) => k === S[i].k));
  const m = movement(frames, tr, h);
  assert.ok(m.ok, m.reason);
  assert.ok(m.distance > 2.5 && m.distance < 4.5, "distance " + m.distance);
  assert.equal(m.jumps.length, 1);
  assert.ok(Math.abs(m.jumps[0].height - 0.44) < 0.12, "jump " + m.jumps[0].height);
  assert.ok(m.top > 3 && m.top < 6, "top " + m.top);
});

import { detectJumps, G as G2, JumpCounter, synthSensor } from "../src/motion/jumpSensor";
test("jump sensor: counts each jump and gets the height from hang time", () => {
  const fl = [0.5, 0.62, 0.45, 0.7], j = detectJumps(synthSensor(fl));
  assert.equal(j.length, 4);
  j.forEach((x, i) => { assert.ok(Math.abs(x.flight - fl[i]) < 0.035, `${x.flight} vs ${fl[i]}`); assert.ok(x.impact > 2); });
  assert.ok(Math.abs(j[3].height - (9.81 * 0.49) / 8) < 0.05);
});
test("jump sensor: walking, a short dip and a phone set down aren't jumps", () => {
  const c = new JumpCounter(); let t = 0;
  for (let i = 0; i < 600; i++) { c.push(t, G2 + Math.sin(t * 9) * 2); t += 1 / 60; }       // walking
  for (let i = 0; i < 5; i++) { c.push(t, 1); t += 1 / 60; }                               // 80 ms blip
  for (let i = 0; i < 30; i++) { c.push(t, G2); t += 1 / 60; }
  for (let i = 0; i < 24; i++) { c.push(t, 0.3); t += 1 / 60; }                            // falls 0.4 s...
  for (let i = 0; i < 60; i++) { c.push(t, G2 * 1.1); t += 1 / 60; }                       // ...onto a couch
  assert.equal(c.jumps.length, 0);
});

test("the model spike passes every check and each common flaw is caught", () => {
  const m = analyze(synthAttack({ fps: 60 }), "attack");
  assert.equal(m.style!.name, "Bow and arrow, high");
  assert.deepEqual(m.metrics.filter((x) => x.status === "work" || x.status === "ok").map((x) => x.id), []);
  const bad = (f: any, id: string) => { const a = analyze(synthAttack({ fps: 60, flaw: f }), "attack"); const x = a.metrics.find((q) => q.id === id)!; assert.notEqual(x.status, "good", `${f}: ${id} ${x.text}`); return a; };
  bad("no-arms-back", "arms-back"); bad("low-elbow", "bow"); bad("no-snap", "snap"); bad("straight-arm", "ear");
  assert.equal(analyze(synthAttack({ flaw: "low-elbow" }), "attack").style!.name, "Bow and arrow, low");
  assert.equal(analyze(synthAttack({ flaw: "straight-arm" }), "attack").style!.name, "Straight");
  assert.equal(analyze(synthAttack({ flaw: "circular" }), "attack").style!.name, "Circular");
});

import { butterworth, dropGlitches, fixSwaps } from "../src/motion/filter";
test("filter: Butterworth keeps the movement and removes the jitter, with no lag", () => {
  const fs = 60, xs = Array.from({ length: 180 }, (_, i) => Math.sin((2 * Math.PI * 2 * i) / fs)), noisy = xs.map((v, i) => v + 0.3 * Math.sin(i * 2.9) * Math.cos(i * 1.7));
  const y = butterworth(noisy, fs, 7), err = (a: number[]) => Math.sqrt(a.reduce((s, v, i) => s + (v - xs[i]) ** 2, 0) / a.length);
  assert.ok(err(y) < err(noisy) * 0.5, `${err(y)} vs ${err(noisy)}`);
  const am = (a: number[]) => { let b = 30; for (let i = 30; i < 46; i++) if (a[i] > a[b]) b = i; return b; };
  assert.ok(Math.abs(am(xs) - am(y)) <= 1, `no lag ${am(xs)} ${am(y)}`);
});
test("filter: swapped arms go back to their own side, and a one-frame jump is dropped", () => {
  const S = synthAttack({ fps: 60 }), bad = S.map((f) => ({ t: f.t, k: f.k.slice() }));
  for (const i of [80, 81]) for (const [l, r] of [[13, 14], [15, 16], [19, 20]]) { const t = bad[i].k[l]; bad[i].k[l] = bad[i].k[r]; bad[i].k[r] = t; }
  const fixed = fixSwaps(bad); assert.deepEqual(fixed[80].k[16], S[80].k[16]);
  const g = S.map((f) => ({ t: f.t, k: f.k.slice() })); g[50].k[16] = [g[50].k[16]![0] + 200, g[50].k[16]![1], 0.9];
  assert.equal(dropGlitches(g, 600)[50].k[16], null);
});

import { fromRoi, readPoses, roiFor, snapFps, testSource } from "../src/motion/pose";
import { anglesCsv, mot, trc } from "../src/motion/export";
test("tracking: crop box around her, back to full-picture points, and the clip's frame rate", () => {
  const k = synthAttack()[0].k, r = roiFor(k, 3200, 1100)!;
  assert.ok(r[2] === r[3] && r[0] >= 0 && r[1] >= 0 && r[1] + r[3] <= 1100);
  for (const p of k) if (p) assert.ok(p[0] >= r[0] && p[0] <= r[0] + r[2] && p[1] >= r[1] && p[1] <= r[1] + r[3]);
  assert.deepEqual(fromRoi([100, 50, 400, 400], 0.5, 0.25), [300, 150]);
  assert.equal(snapFps([0, 1 / 120, 2 / 120, 3 / 120, 4 / 120]), 120);
  assert.equal(snapFps([0, 0.0334, 0.0667, 0.1]), 30);
});
test("tracking: a tapped player is followed, not the person next to her", async () => {
  const src = await testSource("model", 2), fr = await readPoses(src, { fps: 30, focus: [200, 880, 0.3] });
  assert.ok(fr.length > 60 && fr.every((f) => f.poses.length === 1));
  assert.ok(fr.every((f) => f.poses[0][27]![0] < 1500 || f.t > 1.5), "stays on her, not the bystander");
});
test("exports: spreadsheet, OpenSim TRC and MOT with one row per frame", () => {
  const fr = synthAttack({ fps: 30 }), a = analyze(fr, "attack");
  const csv = anglesCsv(a).trim().split("\n"); assert.equal(csv.length, fr.length + 1); assert.match(csv[0], /^time_s,knee_deg/);
  assert.ok(csv.some((l) => l.endsWith(",Contact")));
  const t = trc(fr, a).split("\n"); assert.match(t[0], /^PathFileType\t4/); assert.equal(t[2].split("\t")[3], "19");
  const row = t.find((l) => l.startsWith("1\t"))!.split("\t"); assert.equal(row.length, 2 + 19 * 3);
  assert.match(mot(a), /inDegrees=yes\nendheader\ntime\tknee_angle/);
});

import { synthFrontLanding } from "../src/motion/synth";
test("landing screen from the side: a stiff, straight-legged, flat landing is flagged; the model's isn't", () => {
  const st = (a: any, id: string) => a.metrics.find((m: any) => m.id === id)?.status;
  const good = analyze(synthAttack({ fps: 60 }), "attack"), stiff = analyze(synthAttack({ fps: 60, flaw: "stiff-landing" }), "attack");
  assert.equal(good.view, "side");
  for (const id of ["ic-knee", "ic-hip", "toe-heel", "knee-disp", "landing-screen"]) assert.equal(st(good, id), "good", id);
  for (const id of ["ic-knee", "knee-disp"]) assert.equal(st(stiff, id), "work", id);
  assert.notEqual(st(stiff, "toe-heel"), "good"); assert.notEqual(st(stiff, "landing-screen"), "good");
});
test("landing screen from the front: knees caving in, a narrow stance and leaning are each caught", () => {
  const st = (o: any, id: string) => analyze(synthFrontLanding(o), "block").metrics.find((m) => m.id === id)?.status;
  const a = analyze(synthFrontLanding(), "block");
  assert.equal(a.view, "front"); assert.equal(a.viewAuto, true);
  for (const id of ["valgus", "stance", "lat-trunk", "asym"]) assert.equal(st({}, id), "good", id);
  assert.equal(st({ valgus: true }, "valgus"), "work");
  assert.equal(st({ stance: "narrow" }, "stance"), "work");
  assert.notEqual(st({ lean: true }, "lat-trunk"), "good");
  assert.ok(!a.metrics.some((m) => m.id === "ic-knee"), "side-only checks wait for a side view");
});

import { centerOfMass, SEGMENTS } from "../src/motion/mechanics";
import { synthJumps } from "../src/motion/synth";
test("center of mass: de Leva's segment masses add to the whole body, and the center sits near the hips", () => {
  assert.ok(Math.abs(SEGMENTS.reduce((s, g) => s + g.m, 0) - 1) < 0.002);
  const k = synthAttack()[0].k, c = centerOfMass(k)!, hip = k[23]!, sh = k[11]!;
  assert.ok(c[1] < hip[1] + 5 && c[1] > sh[1], `COM ${c[1]} between shoulders ${sh[1]} and hips ${hip[1]}`);
  assert.equal(centerOfMass(k.map(() => null)), null);
});

test("jump tests: a countermovement jump, a drop jump with contact time and RSI, and tuck jumps", () => {
  const cmj = analyze(synthJumps({ kind: "cmj", flight: 0.5 }), "jump", { heightM: 1.7 });
  assert.equal(cmj.test!.kind, "cmj");
  assert.ok(Math.abs(cmj.jump! - 0.306) < 0.02, String(cmj.jump));
  const rise = cmj.metrics.find((m) => m.id === "com-rise")!.value!;
  assert.ok(Math.abs(rise - 0.306) < 0.06, `body center rise ${rise}`);
  const dj = analyze(synthJumps({ kind: "drop", contact: 0.2 }), "jump", { heightM: 1.7 });
  assert.equal(dj.test!.kind, "drop");
  const gct = dj.metrics.find((m) => m.id === "gct")!.value!, rsi = dj.metrics.find((m) => m.id === "rsi")!.value!;
  assert.ok(Math.abs(gct - 0.2) < 0.02, `contact ${gct}`);
  assert.ok(Math.abs(rsi - 0.306 / 0.2) < 0.2, `rsi ${rsi}`);
  const good = analyze(synthJumps({ kind: "tuck", n: 8 }), "jump", { heightM: 1.7 });
  assert.equal(good.test!.kind, "tuck"); assert.equal(good.test!.jumps.length, 8);
  assert.equal(good.metrics.find((m) => m.id === "tj-score")!.value, 0);
  const bad = analyze(synthJumps({ kind: "tuck", n: 8, valgus: true, lowTuck: true, pause: true, drift: true }), "jump", { heightM: 1.7 });
  const st = (id: string) => bad.metrics.find((m) => m.id === id)!.status;
  assert.notEqual(st("tj-valgus"), "good"); assert.notEqual(st("tj-thighs"), "good"); assert.notEqual(st("tj-pause"), "good"); assert.notEqual(st("tj-spot"), "good");
  assert.ok(bad.metrics.find((m) => m.id === "tj-score")!.value! >= 4);
});

test("kinematic sequence: trunk, upper arm, elbow, hand in order on the model swing in slow motion; ungraded at 60 fps", () => {
  const slow = analyze(synthAttack({ fps: 120 }), "attack"), m = slow.metrics.find((x) => x.id === "sequence")!;
  assert.equal(m.status, "good", m.text); assert.equal(m.text, "Trunk → Upper arm → Elbow → Hand"); assert.equal(slow.seq!.links.length, 4);
  assert.equal(analyze(synthAttack({ fps: 60 }), "attack").metrics.find((x) => x.id === "sequence")!.status, "info");
});

import { lengthMeters } from "../src/motion/mechanics";
test("reach lengths parse in feet and inches, inches, cm and meters", () => {
  assert.ok(Math.abs(lengthMeters(`7'6"`)! - 2.286) < 0.001);
  assert.ok(Math.abs(lengthMeters("7-6")! - 2.286) < 0.001);
  assert.ok(Math.abs(lengthMeters("90 in")! - 2.286) < 0.001);
  assert.equal(lengthMeters("229 cm"), 2.29); assert.equal(lengthMeters("2.29"), 2.29);
  assert.equal(lengthMeters("tall"), null); assert.equal(lengthMeters("12'0\""), null);
});

test("single-leg jumps: the leg is read from which foot stays down, and two-feet checks drop out", () => {
  const l = analyze(synthJumps({ kind: "cmj", oneLeg: "l" }), "jump", { heightM: 1.7 }), r = analyze(synthJumps({ kind: "cmj", oneLeg: "r" }), "jump", { heightM: 1.7 });
  assert.equal(l.test!.leg, "L"); assert.equal(r.test!.leg, "R");
  assert.ok(!l.metrics.some((m) => m.id === "two-feet" || m.id === "asym"));
  assert.equal(analyze(synthJumps({ kind: "cmj" }), "jump", { heightM: 1.7 }).test!.leg, undefined);
});

test("approach footwork: four touchdowns, the long second-to-last step measured, a short one flagged", () => {
  const a = analyze(synthAttack({ fps: 60 }), "attack", { heightM: 1.7 }), m = (r: typeof a, id: string) => r.metrics.find((x) => x.id === id)!;
  assert.equal(m(a, "steps").value, 4); assert.equal(a.steps!.length, 4);
  assert.ok(Math.abs(m(a, "orient-step").value! - 0.69) < 0.05, String(m(a, "orient-step").value)); assert.equal(m(a, "orient-step").status, "good");
  assert.ok(m(a, "close-time").value! < 0.15);
  const s = analyze(synthAttack({ fps: 60, flaw: "short-step" }), "attack", { heightM: 1.7 });
  assert.equal(m(s, "orient-step").status, "work", m(s, "orient-step").text);
});

import { trackBall, ballStats } from "../src/motion/ball";
import { synthServe, synthBall, SERVE_CONTACT } from "../src/motion/synth";
test("the ball: followed through a serve and a spike; speed, launch angle and toss against known answers", async () => {
  for (const [kind, fr, speed, angle] of [["serve", synthServe({ fps: 60 }), 15, 6], ["spike", synthAttack({ fps: 60 }), 17, -18]] as const) {
    const balls = synthBall(fr, kind === "serve" ? { kind, contactT: SERVE_CONTACT, h: 5000 } : { kind, h: 5000 });
    const det = async (t: number, roi: [number, number, number, number]) => { const i = fr.findIndex((f) => f.t >= t - 1e-6), b = balls[i]; return b && b[0] >= roi[0] && b[0] <= roi[0] + roi[2] && b[1] >= roi[1] && b[1] <= roi[1] + roi[3] ? [[b[0], b[1], b[2], 0.8] as [number, number, number, number]] : []; };
    const res = analyze(fr, kind === "serve" ? "serve" : "attack", { heightM: 1.7 });
    const st = ballStats(await trackBall(fr, det, { heightM: 1.7, w: 3200, h: 5000 }), fr, res, false);
    assert.ok(st.speed != null && Math.abs(st.speed - speed) < 1, `${kind} speed ${st.speed}`);
    assert.ok(st.angle != null && Math.abs(st.angle - angle) < 2.5, `${kind} angle ${st.angle}`);
    assert.ok(st.scaleFromBall);
    if (kind === "serve") assert.ok(st.toss != null && Math.abs(st.toss - 0.45) < 0.06, `toss ${st.toss}`);
  }
});

import { synthBlock } from "../src/motion/synth";
test("blocking from across the net: the move, the footwork, hands over the net, square, drift, swing", () => {
  const get = (a: ReturnType<typeof analyze>, id: string) => a.metrics.find((m) => m.id === id);
  const slide = analyze(synthBlock({}), "block", { heightM: 1.7 }), cross = analyze(synthBlock({ footwork: "cross" }), "block", { heightM: 1.7 });
  assert.equal(slide.view, "front");
  assert.ok(Math.abs(get(slide, "block-move")!.value! - 1.5) < 0.15, String(get(slide, "block-move")!.value));
  assert.equal(get(slide, "footwork")!.text, "Slide step"); assert.equal(get(cross, "footwork")!.text, "Crossover");
  assert.ok(get(slide, "over-net")!.value! > 0); assert.equal(get(slide, "square")!.status, "good"); assert.equal(get(slide, "block-drift")!.status, "good");
  assert.equal(get(slide, "block-style")!.text, "Hands up the whole way");
  const bad = analyze(synthBlock({ footwork: "cross", notSquare: true, drift: true, swing: true }), "block", { heightM: 1.7 });
  assert.equal(get(bad, "square")!.status, "work"); assert.equal(get(bad, "block-drift")!.status, "work"); assert.equal(get(bad, "block-style")!.text, "Swing block");
  assert.ok(!get(bad, "hands-early"));
  assert.ok(analyze(synthBlock({}), "block", { heightM: 1.7, net: 2.43 }).metrics.find((m) => m.id === "over-net")!.value! < get(slide, "over-net")!.value! - 0.15);
});

test("passing: contact when the platform is set, a swing flagged, leaning in, feet before arms", () => {
  const get = (a: ReturnType<typeof analyze>, id: string) => a.metrics.find((m) => m.id === id)!;
  const good = analyze(synthPass({}), "pass", { heightM: 1.7 });
  assert.ok(Math.abs(good.phases.find((p) => p.id === "contact")!.t - 1.2) < 0.05);
  for (const id of ["swing", "lean", "feet-first"]) assert.equal(get(good, id).status, "good", id);
  assert.equal(get(analyze(synthPass({ swing: true }), "pass", { heightM: 1.7 }), "swing").status, "work");
  assert.equal(get(analyze(synthPass({ upright: true }), "pass", { heightM: 1.7 }), "lean").status, "work");
  assert.equal(get(analyze(synthPass({ armsFirst: true }), "pass", { heightM: 1.7 }), "feet-first").status, "work");
  assert.equal(analyze(synthPass({}), "pass", { heightM: 1.7, contactT: 1.5 }).phases.find((p) => p.id === "contact")!.t, 1.5);
});

import { synthSet } from "../src/motion/synth";
test("setting: full finish, legs before arms, the same body for every set, jump-set timing", () => {
  const get = (a: ReturnType<typeof analyze>, id: string) => a.metrics.find((m) => m.id === id)!;
  const good = analyze(synthSet({}), "set", { heightM: 1.7 });
  for (const id of ["finish", "legs-first", "disguise", "legs"]) assert.equal(get(good, id).status, "good", id);
  assert.equal(get(analyze(synthSet({ lateLegs: true }), "set", { heightM: 1.7 }), "legs-first").status, "work");
  assert.equal(get(analyze(synthSet({ leanBack: true }), "set", { heightM: 1.7 }), "disguise").status, "work");
  assert.equal(get(analyze(synthSet({ armsOnly: true }), "set", { heightM: 1.7 }), "legs").status, "work");
  assert.ok(get(analyze(synthSet({ jump: true }), "set", { heightM: 1.7, contactT: 1.0 }), "jump-set"));
});

import { rowsFor } from "../src/features/motion/TeamBoard";
test("team board: bests, touch, symmetry and the screening flags", () => {
  const at = new Date().toISOString().slice(0, 10), rep = (o: any) => ({ id: Math.random().toString(), at, score: null, m: {}, ...o });
  const [r] = rowsFor([{ id: "p1", profile: { reach: "7'4\"" }, motion: [
    rep({ skill: "attack", jump: 0.5, m: { "ball-speed": 15 } }), rep({ skill: "attack", jump: 0.55 }),
    rep({ skill: "jump", test: "cmj-L", jump: 0.15 }), rep({ skill: "jump", test: "cmj-R", jump: 0.2 }),
    rep({ skill: "jump", test: "tuck", m: { "tj-score": 7, "tj-rsi": 1.2 } }), rep({ skill: "block", m: { valgus: 14 } }),
  ] }]);
  assert.equal(r.jump, 0.55); assert.ok(Math.abs(r.touch! - (2.2352 + 0.55)) < 0.01); assert.equal(r.lsi, 75); assert.equal(r.rsi, 1.2); assert.equal(r.ball, 15);
  assert.equal(r.flags.length, 3);
});
