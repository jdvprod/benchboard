import { test } from "node:test";
import assert from "node:assert/strict";
import { detail, fmtMeasure, ics, measure, message, sum, tap, trend, weekly } from "../src/lessons/reps";

test("lessons: each skill's number", () => {
  assert.equal(measure({ passing: { "3": 2, "2": 1, "0": 1 } }, "passing"), 2);
  assert.equal(measure({ serving: { ace: 1, in: 7, out: 2 } }, "serving"), 0.8);
  assert.equal(measure({ hitting: { kill: 4, play: 4, err: 2 } }, "hitting"), 0.2);
  assert.equal(measure({}, "setting"), null);
  assert.equal(fmtMeasure("hitting", 0.3125), ".313");
  assert.equal(fmtMeasure("hitting", -0.1), "-.100");
  assert.equal(fmtMeasure("passing", 2), "2.00");
  assert.equal(fmtMeasure("defense", 0.666), "67%");
  assert.equal(detail({ serving: { ace: 1, out: 2 } }, "serving"), "1 ace, 2 error");
});

test("lessons: tapping counts up and back down to nothing", () => {
  let r = tap({}, "passing", "3"); r = tap(r, "passing", "3"); r = tap(r, "passing", "1");
  assert.deepEqual(r, { passing: { "3": 2, "1": 1 } });
  r = tap(r, "passing", "1", -1); r = tap(r, "passing", "3", -5);
  assert.deepEqual(r, {});
  assert.deepEqual(sum([{ passing: { "3": 1 } }, { passing: { "3": 2, "0": 1 }, serving: { in: 3 } }]), { passing: { "3": 3, "0": 1 }, serving: { in: 3 } });
});

test("lessons: progress runs oldest to newest and skips sessions without that skill", () => {
  const t = trend([{ starts: "2030-01-08T00:00:00Z", reps: { passing: { "2": 2 } } }, { starts: "2030-01-01T00:00:00Z", reps: { passing: { "3": 1, "1": 1 } } }, { starts: "2030-01-05T00:00:00Z", reps: { serving: { in: 1 } } }], "passing");
  assert.deepEqual(t.map((x) => x.v), [2, 2]);
  assert.equal(t[0].at, "2030-01-01T00:00:00Z");
});

test("lessons: calendar files and weekly repeats", () => {
  const f = ics([{ id: "ls1", starts: "2030-01-05T17:00:00Z", minutes: 90, kind: "clinic", title: "Serve clinic; level 2", place: "Gym A, Court 3", focus: ["serving"], shared_note: "Bring water" }], new Date("2030-01-01T00:00:00Z"));
  assert.match(f, /DTSTART:20300105T170000Z\r\nDTEND:20300105T183000Z/);
  assert.ok(f.includes("SUMMARY:Serve clinic\\; level 2"));
  assert.ok(f.includes("LOCATION:Gym A\\, Court 3"));
  assert.ok(f.includes("DESCRIPTION:Focus: Serving\\nBring water"));
  assert.ok(f.split("\r\n").every((l) => l.length <= 75));
  const w = weekly("2030-01-05T17:00:00.000Z", 3);
  assert.equal(w.length, 3);
  assert.equal(new Date(w[2]).getTime() - new Date(w[0]).getTime() >= 13 * 86400000, true);
  assert.equal(new Date(w[1]).getHours(), new Date(w[0]).getHours(), "same time of day across daylight saving");
  assert.match(message({ id: "x", starts: "2030-01-05T17:00:00Z", minutes: 60, kind: "private", focus: ["passing"] }, "Mia"), /^Hi Mia, here's your private lesson: .* \(60 min\)\.\nWe'll work on: passing\.$/);
});

import { gendersFor, isAdultLevel } from "../src/data/model";
test("team levels: college, pro and adult teams are women's and men's", () => {
  for (const l of ["College", "Professional", "Adult / rec", "NCAA D1", "Pro league"]) assert.ok(isAdultLevel(l), l);
  for (const l of ["Varsity", "JV", "16U Club", "18U Open", "Middle school", ""]) assert.ok(!isAdultLevel(l), l);
  assert.deepEqual(gendersFor("Professional").map((x) => x[1]), ["Women", "Men", "Coed"]);
});

import { parseScoutQuery } from "../src/film/scout";
import { parseQuery } from "../src/film/query";
test("film: scouting search in plain words", () => {
  assert.deepEqual(parseScoutQuery("every attack by #12"), { codes: ["K", "TA", "AE"], nums: ["12"], label: "#12's attacks" });
  assert.deepEqual(parseScoutQuery("all their blocks").codes, ["B"]);
  assert.deepEqual(parseScoutQuery("#7 kills").nums, ["7"]);
  assert.deepEqual(parseScoutQuery("attempts by number 3").codes, ["K", "TA", "AE"]);
  assert.equal(parseScoutQuery("everything 14 did").codes, null);
});
test("film: our match search covers the coach's examples", () => {
  const roster = [{ id: "p7", first: "Maya", last: "Chen", num: "7" }];
  assert.deepEqual(parseQuery("all blocking clips", roster).q.codes, ["BS", "BA", "BT", "BE"]);
  assert.deepEqual(parseQuery("all kills from the opponent", roster).q.codes, ["OK"]);
  const a = parseQuery("all attempts by #7", roster).q; assert.deepEqual(a.players, ["p7"]); assert.ok(a.codes!.includes("TA"));
});
test("film: plays by the other team, in our film", () => {
  assert.deepEqual(parseQuery("aces by the other team").q.codes, ["OA"]);
  assert.deepEqual(parseQuery("their blocks").q.codes, ["AB"]);
  assert.deepEqual(parseQuery("opponent errors").q.codes, ["OE"]);
  assert.deepEqual(parseQuery("our blocks").q.codes, ["BS", "BA", "BT", "BE"]);
});

import { flowOf, runsOf } from "../src/ui/Momentum";
test("momentum: score flow and scoring runs", () => {
  const r = (w: "us" | "them", to: "us" | "them" | null = null) => ({ w, server: w, rot: 1, rotB: 1, srvP: null, pass: null, firstAtk: null, onCourt: [], end: w === "us" ? "K" : "OK", p: null, to }) as any;
  const f = flowOf([r("us"), r("us"), r("us"), r("them"), r("them", "us"), r("us"), r("us"), r("us"), r("us")]);
  assert.deepEqual(f.map((p) => p.d), [0, 1, 2, 3, 2, 1, 2, 3, 4, 5]);
  assert.equal(f[5].to, "us");
  assert.deepEqual(runsOf(f).map((x) => [x.side, x.len]), [["us", 3], ["us", 4]]);
});

import { posOf, POS_ANGLE } from "../src/features/lineup/RotationWheel";
test("rotation wheel: players move one spot clockwise each rotation", () => {
  assert.equal(posOf(0, 1), 1); assert.equal(posOf(1, 2), 1); assert.equal(posOf(0, 2), 6); assert.equal(posOf(3, 2), 3);
  for (let k = 0; k < 6; k++) for (let r = 1; r < 6; r++) assert.equal((POS_ANGLE[posOf(k, r + 1)] - POS_ANGLE[posOf(k, r)] + 360) % 360, 60);
});

import { LIBRARY, AREAS } from "../src/drills/content";
test("drill library: big, leveled, no duplicate ids, every drill complete", () => {
  assert.ok(LIBRARY.length >= 140, String(LIBRARY.length));
  assert.equal(new Set(LIBRARY.map((x) => x.id)).size, LIBRARY.length);
  for (const a of AREAS) for (const l of ["Beginner", "Intermediate", "Advanced"]) assert.ok(a.drills.some((x) => x.level === l), a.id + " " + l);
  for (const x of LIBRARY) { assert.ok(x.how.length >= 2 && x.points.length >= 2 && x.minutes > 0 && x.needs, x.id); }
});

import { groupOf } from "../src/features/notes/NotesPage";
test("notes: a picked set of players is named for its position group", () => {
  const P = [{ id: "a", pos: "OH" }, { id: "b", pos: "OH" }, { id: "c", pos: "MB" }, { id: "d", pos: "L" }];
  assert.equal(groupOf(P, ["a", "b"]), "Outsides");
  assert.equal(groupOf(P, ["a", "b", "d"]), "Passers");
  assert.equal(groupOf(P, ["c"]), null, "one player is just that player");
  assert.equal(groupOf(P, ["a", "c"]), null);
});

import { ALL_QUESTIONS, MENTAL, quizFor } from "../src/drills/mentalData";
test("drill library, mental game: every situation has a valid best answer and an explanation; the mixed test draws 10 different ones", () => {
  assert.ok(MENTAL.length >= 8 && ALL_QUESTIONS.length >= 40, String(ALL_QUESTIONS.length));
  for (const x of ALL_QUESTIONS) { assert.ok(x.answer >= 0 && x.answer < x.options.length, x.q); assert.ok(x.why.length > 30, x.q); assert.equal(new Set(x.options).size, x.options.length, x.q); }
  const t = quizFor("all", 10, 42); assert.equal(t.length, 10); assert.equal(new Set(t.map((x) => x.q)).size, 10);
  assert.deepEqual(quizFor("all", 10, 42).map((x) => x.q), t.map((x) => x.q), "same seed, same test");
  assert.equal(quizFor("pressure").length, MENTAL.find((m) => m.id === "pressure")!.questions.length);
});
import { shuffled } from "../src/drills/mentalData";
test("drill library quiz: options are shuffled but the best answer follows", () => {
  const places = new Set<number>();
  for (const [i, x] of ALL_QUESTIONS.entries()) { const s = shuffled(x, 7 + i); assert.equal(s.options[s.answer], x.options[x.answer]); places.add(s.answer); }
  assert.ok(places.size >= 3, "the answer isn't always in one spot");
});

test("drill library: every drill has a unique id, steps and coaching points", () => {
  const ids = LIBRARY.map((x) => x.id); assert.equal(new Set(ids).size, ids.length, ids.filter((x, i) => ids.indexOf(x) !== i).join(", "));
  for (const x of LIBRARY) { assert.ok(x.how.length >= 1 && x.points.length >= 1, x.id); assert.ok(x.minutes > 0, x.id); }
  assert.ok(LIBRARY.length >= 300, String(LIBRARY.length));
});
test("drill library quiz: a difficulty picks only that level, with enough hard situations for a full test", () => {
  const hard = quizFor("all", 10, 3, "Advanced"); assert.equal(hard.length, 10); assert.ok(hard.every((x) => x.level === "Advanced"));
  assert.ok(ALL_QUESTIONS.filter((x) => x.level === "Advanced").length >= 40);
  for (const t of MENTAL) { const q = quizFor(t.id, 10, 1, "Advanced"); assert.ok(q.length >= 1, t.id); }
});

import { WORK_TOPICS } from "../src/drills/workData";
test("work team school: each job has ideas, a drill and situations at more than one level, and isn't in the Game IQ test", () => {
  assert.deepEqual(WORK_TOPICS.map((t) => t.id), ["work-basics", "line-judge", "scorekeeper", "libero-tracker", "down-ref"]);
  for (const t of WORK_TOPICS) { assert.ok(t.ideas.length >= 4 && t.drills.length >= 1 && t.questions.length >= 5, t.id); assert.ok(new Set(t.questions.map((x) => x.level)).size >= 2, t.id); }
  const work = new Set(WORK_TOPICS.flatMap((t) => t.questions.map((x) => x.q)));
  for (let s = 1; s < 40; s++) assert.ok(!quizFor("all", 10, s).some((x) => work.has(x.q)));
  assert.equal(quizFor("line-judge").length, WORK_TOPICS[1].questions.length);
});
