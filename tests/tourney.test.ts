import { test } from "node:test";
import assert from "node:assert/strict";
import { changes, collect, getter, ours, parseAesLink, readSchedule, readTeams, Snap, teamName as teamNameOf } from "../supabase/functions/tourney/index";
import { mergeAes, due } from "../src/tournament/aes";
import { Tournament } from "../src/tournament/model";

// @ts-ignore: shared plain-JS fixture
import * as F from "../e2e/fixtures/aes.cjs";
const { KEY, pm, US, M, C, L } = F as any;
function fakeAes(over: Record<string, unknown> = {}) { const f = (F as any).fakeFetch({ ...(F as any).routes(), ...over }); return { f }; }

test("reads an AES link: event key, division and team", () => {
  assert.deepEqual(parseAesLink(`https://results.advancedeventsystems.com/event/${KEY}/divisions/193839/teams/501/schedule`), { key: KEY, division: "193839", team: "501" });
  assert.deepEqual(parseAesLink(`https://results.advancedeventsystems.com/event/${KEY}/home`), { key: KEY, division: undefined, team: undefined });
  assert.equal(parseAesLink("https://example.com/hello"), null);
});

test("a team's whole AES schedule: pool games, work duty, bracket path, the pool's other results", async () => {
  const { f } = fakeAes();
  const s = await readSchedule(getter(f as any, 0), KEY, "193839", "501");
  assert.equal(s.event, "Far Western Qualifier"); assert.equal(s.site, "Reno-Sparks Convention Center"); assert.equal(s.team, "Clovis North 16");
  assert.equal(s.pool, "Pool 3"); assert.deepEqual(s.poolTeams, ["Mavericks 16-1", "Coast 16 Navy", "Legacy 16 Red"]);
  const g = ours(s).games;
  assert.deepEqual(g.map((m) => m.id), ["1", "2", "3", "18", "19"], "pool games, the pool match we ref, the bracket match and the bracket work duty");
  assert.deepEqual([g[0].day, g[0].time, g[0].court], ["2027-03-13", "08:00", "12"]);
  assert.equal(g[3].stage, "bracket"); assert.match(g[3].round!, /Gold Bracket/);
  assert.deepEqual(ours(s).others.map((m) => m.id), ["4"], "the other pool match, for standings");
  const teams = await readTeams(getter(f as any, 0), KEY, "193839");
  assert.deepEqual(teams.map((t) => t.name), ["Clovis North 16", "Coast 16 Navy", "Legacy 16 Red", "Mavericks 16-1"]);
});

test("schedule changes in words: court move, time change, new duty, opponent decided", () => {
  const base: Snap = { event: "E", team: "Us", teamId: "1", poolTeams: [], matches: [
    { id: "a", stage: "pool", day: "2027-03-13", time: "08:00", court: "12", a: "Us", aId: "1", b: "Them", bId: "2", sets: [], done: false },
    { id: "b", stage: "pool", day: "2027-03-13", time: "10:00", court: "12", a: "Them", aId: "2", b: "Us", bId: "1", sets: [], done: false },
    { id: "c", stage: "bracket", day: "2027-03-14", time: "11:00", court: "4", round: "Gold", a: "Us", aId: "1", b: "Winner of M18", sets: [], done: false },
  ] };
  const next: Snap = { ...base, matches: [
    { ...base.matches[0], court: "7" },
    { ...base.matches[1], time: "10:30" },
    { ...base.matches[2], b: "Rivals", bId: "9" },
    { id: "d", stage: "pool", day: "2027-03-13", time: "12:00", court: "12", a: "X", aId: "5", b: "Y", bId: "6", workId: "1", sets: [], done: false },
  ] };
  const said = changes(base, next, (t) => t || "");
  assert.deepEqual(said, ["Court change: vs Them now on Court 7 at 08:00", "Time change: vs Them now at 10:30 on Court 12", "New: Work: X vs Y at 12:00 on Court 12", "Opponent set: Gold vs Rivals at 11:00 on Court 4"], "in schedule order");
  assert.deepEqual(changes(next, next), [], "nothing new, nothing said");
});

test("merging keeps the coach's own work: started matches, crews, typed games", async () => {
  const { f } = fakeAes();
  const s = await readSchedule(getter(f as any, 0), KEY, "193839", "501");
  let n = 0; const nid = () => "g" + n++;
  const t0: Tournament = { id: "tn", name: "Far Western", start: "2027-03-13", poolTeams: [], others: [], createdAt: 0,
    games: [{ id: "mine", stage: "pool", opp: "Mavericks 16-1", time: "08:00", bestOf: 2, scoring: "25", matchId: "m1" }] };
  const a = mergeAes(t0, s, { bestOf: 2, scoring: "25" }, nid, 1000, undefined, null).t;
  assert.equal((a.aes as any)?.snap, undefined, "the raw AES read isn't stored in the tournament families load");
  const mav = a.games.find((g) => g.src === "1")!;
  assert.equal(mav.id, "mine", "the pasted game is taken over, not doubled"); assert.equal(mav.matchId, "m1"); assert.equal(mav.court, "12");
  assert.deepEqual(mav.res, [[25, 20], [25, 18]], "our sets, our points first");
  const legacy = a.games.find((g) => g.src === "3")!; assert.equal(legacy.opp, "Legacy 16 Red"); assert.deepEqual(legacy.res, undefined);
  const work = a.games.find((g) => g.src === "2")!; assert.equal(work.stage, "work"); assert.equal(work.opp, "Coast 16 Navy vs Legacy 16 Red");
  assert.equal(a.games.find((g) => g.src === "18")!.bestOf, 3, "bracket games default to best of 3");
  assert.equal(a.others.length, 1); assert.equal(a.poolName, "Pool 3");
  // the coach fills a work crew, then AES moves the 10:00 to court 7
  const crewed = { ...a, games: a.games.map((g) => (g.src === "2" ? { ...g, crew: { "Down ref": ["p1"] } } : g)) };
  const { f: f2 } = fakeAes({ [`/api/event/${KEY}/poolsheet/9001`]: { Matches: [
    pm(1, "2027-03-13T08:00:00", "Court 12", US, M, C, [[25, 20], [25, 18]], 1), pm(2, "2027-03-13T09:00:00", "Court 12", C, L, US),
    pm(3, "2027-03-13T10:00:00", "Court 7", L, US, M), pm(4, "2027-03-13T11:00:00", "Court 12", M, C, L) ] } });
  const s2 = await readSchedule(getter(f2 as any, 0), KEY, "193839", "501");
  const b = mergeAes(crewed, s2, { bestOf: 2, scoring: "25" }, nid, 2000, undefined, s);
  assert.deepEqual(b.said, ["Court change: vs Legacy 16 Red now on Court 7 at 10:00"]);
  assert.equal(b.t.games.find((g) => g.src === "3")!.court, "7");
  assert.deepEqual(b.t.games.find((g) => g.src === "2")!.crew, { "Down ref": ["p1"] }, "the work crew stays");
  assert.equal(b.t.log![0].text, b.said[0]);
  assert.equal(b.t.games.length, a.games.length, "nothing doubled");
});

test("checks AES on tournament days only, every few minutes", () => {
  const t = { id: "x", name: "x", start: "2027-03-13", end: "2027-03-14", poolTeams: [], games: [], others: [], createdAt: 0, aes: { key: KEY, division: "1", team: "2", at: 0 } } as Tournament;
  assert.equal(due(t, "2027-03-10", 10_000_000), false);
  assert.equal(due(t, "2027-03-12", 10_000_000), true, "the night before, for the first schedule");
  assert.equal(due({ ...t, aes: { ...t.aes!, at: 10_000_000 - 60_000 } }, "2027-03-13", 10_000_000), false);
  assert.equal(due(t, "2027-03-15", 10_000_000), false);
});

test("collect finds matches anywhere in an answer and keeps pool matches as pool", () => {
  const out = collect([{ Play: { PlayId: 1, FullName: "Pool 2" }, Match: pm(7, "2027-01-01T08:00:00", "Court 1", US, M) }]);
  assert.equal(out.get("7")!.stage, "pool");
});

// @ts-ignore: shared plain-JS fixture
import * as SW from "../e2e/fixtures/sw.cjs";
import { parseSwLink, readers, sourceOf } from "../supabase/functions/tourney/index";
const SWF = SW as any;

test("SportWrench / OTTO EVENT links", () => {
  assert.deepEqual(parseSwLink(`https://eventslegacy.ottoevent.ai/#/events/${SWF.KEY}/divisions/31500/teams/501/results`), { key: SWF.KEY, division: "31500", team: "501" });
  assert.deepEqual(parseSwLink(`https://events.sportwrench.com/#/events/${SWF.KEY}`), { key: SWF.KEY, division: undefined, team: undefined });
  assert.equal(sourceOf(`https://events.sportwrench.com/#/events/${SWF.KEY}`), "sw");
  assert.equal(sourceOf(`https://results.advancedeventsystems.com/event/${KEY}/home`), "aes");
  assert.equal(sourceOf("https://example.com/x"), null);
});

test("a team's SportWrench schedule: pool games, ref duty, bracket match, posted results, pool for standings", async () => {
  const R = readers("sw", SWF.fakeFetch(SWF.routes()), 0);
  const ev = await R.event(R.get, SWF.KEY);
  assert.deepEqual([ev.name, ev.site, ev.start, ev.end, ev.divisions[0].name], ["SoCal Cup: 16/15 Tourney 3", "AIM Sportsplex", "2027-03-13", "2027-03-14", "16/15"]);
  assert.deepEqual((await R.teams(R.get, SWF.KEY, "31500")).map((t: any) => t.name)[0], "Clovis North 16");
  const s = await R.schedule(R.get, SWF.KEY, "31500", "501");
  assert.equal(s.team, "Clovis North 16"); assert.equal(s.pool, "Pool 3");
  assert.deepEqual(s.poolTeams.sort(), ["Coast 16 Navy", "Legacy 16 Red", "Mavericks 16-1"]);
  const g = ours(s).games;
  assert.deepEqual(g.map((m) => m.id), ["sw:m-0001", "sw:m-0002", "sw:m-0003", "sw:b-0018"]);
  assert.deepEqual([g[0].day, g[0].time, g[0].court, g[0].done, g[0].sets], ["2027-03-13", "08:00", "5", true, [[25, 20], [25, 18]]]);
  assert.deepEqual([g[1].a, g[1].b, g[1].workId], ["Coast 16 Navy", "Legacy 16 Red", "501"], "the ref duty names both teams, from the pool sheet");
  assert.equal(g[3].stage, "bracket"); assert.match(g[3].round!, /Gold 1/); assert.equal(g[3].court, "4"); assert.equal(g[3].time, "11:00");
  assert.deepEqual(g[3].next, { win: "1:00 PM, Court 4", lose: "ref 1:00 PM, Court 4" }, "where we go if we win or lose");
  assert.deepEqual(ours(s).others.map((m) => m.id), ["sw:m-0004"]);
  // merged into a tournament: our posted win, the work game, the bracket
  let n = 0; const t = mergeAes({ id: "tn", name: "", start: "2027-03-13", poolTeams: [], games: [], others: [], createdAt: 0 }, s, { bestOf: 2, scoring: "25" }, () => "g" + n++, 1, undefined, null).t;
  assert.deepEqual(t.games.find((x) => x.src === "sw:m-0001")!.res, [[25, 20], [25, 18]]);
  assert.equal(t.games.find((x) => x.src === "sw:m-0002")!.opp, "Coast 16 Navy vs Legacy 16 Red");
  // a court move is caught
  const s2 = await readers("sw", SWF.fakeFetch(SWF.routes({ court3: "AIM Sportsplex HQ Ct 9" })), 0).schedule(readers("sw", SWF.fakeFetch(SWF.routes({ court3: "AIM Sportsplex HQ Ct 9" })), 0).get, SWF.KEY, "31500", "501");
  assert.deepEqual(changes(s, s2), ["Court change: vs Mavericks 16-1 now on Court 9 at 10:00"]);
});

import { findTeams } from "../supabase/functions/tourney/index";
test("find a team by name or club across an event's divisions", async () => {
  const R = readers("sw", SWF.fakeFetch(SWF.routes()), 0);
  assert.deepEqual((await findTeams(R, SWF.KEY, "legacy red")).map((t) => [t.name, t.division, t.divisionName]), [["Legacy 16 Red", "31500", "16/15"]]);
  assert.deepEqual((await findTeams(R, SWF.KEY, "clovis volleyball")).map((t) => t.id), ["501"], "by club too");
  assert.deepEqual(await findTeams(R, SWF.KEY, "  "), []);
  const A = readers("aes", (F as any).fakeFetch((F as any).routes()), 0);
  assert.deepEqual((await findTeams(A, KEY, "coast")).map((t) => t.name), ["Coast 16 Navy"]);
});

test("names lose region codes; standings use the pool we play last", () => {
  assert.equal(teamNameOf("1United 12N Blue (NT)"), "1United 12N Blue"); assert.equal(teamNameOf("Coast 16 (3)"), "Coast 16"); assert.equal(teamNameOf("Team (Blue)"), "Team (Blue)");
  const m = (id: string, day: string, group: string, a: string, b: string, aId?: string, bId?: string) => ({ id, stage: "pool" as const, day, time: "08:00", group, a, b, aId, bId, sets: [], done: false });
  const s: Snap = { event: "E", team: "Us", teamId: "1", poolTeams: [], matches: [
    m("1", "2026-02-14", "Pool C", "Us", "A", "1", "2"), m("2", "2026-02-14", "Pool C", "A", "B", "2", "3"),
    m("3", "2026-02-15", "Pool 7", "Us", "X", "1", "8"), m("4", "2026-02-15", "Pool 7", "X", "Y", "8", "9") ] };
  assert.deepEqual(ours(s).others.map((x) => x.id), ["4"]);
});
