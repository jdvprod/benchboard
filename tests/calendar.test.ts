import { test } from "node:test";
import assert from "node:assert/strict";
import { calFeed, teamCalendar } from "../src/live/calendar";

const d: any = {
  team: { name: "Fresno 16s", schedule: [{ id: "a", date: "2026-12-20", time: "18:00", opp: "Clovis", site: "away", event: "Clovis HS" }, { id: "old", date: "2026-11-01", time: "18:00", opp: "Old", site: "home", event: "" }],
    tournaments: [{ id: "t1", name: "SoCal Cup", site: "Anaheim CC", start: "2026-12-27", end: "2026-12-28", games: [
      { id: "g1", day: "2026-12-27", time: "08:00", opp: "Mizuno 16", court: "12", stage: "pool" },
      { id: "w1", day: "2026-12-27", time: "09:00", opp: "", court: "12", stage: "work" }] }] },
  practices: [{ id: "p1", date: "2026-12-16", start: "17:30", title: "Serve receive" }],
};

test("calendar items: games, tournament games (no work duty) and practices, in order", () => {
  const it = teamCalendar(d, "https://live.x/#/t/ABCD", "2026-12-14");
  assert.deepEqual(it.map((x) => x.uid), ["p-p1", "s-a", "g-g1"]);
  assert.equal(it[1].title, "Fresno 16s at Clovis");
  assert.equal(it[2].where, "Anaheim CC · Court 12");
  assert.equal(it[0].title, "Fresno 16s practice: Serve receive");
});

test("feed: answers a calendar for a real team, 404 for unknown, 503 when the server can't be reached", async () => {
  let asked: any;
  const ok: any = async (u: string, init: any) => { asked = { u, body: JSON.parse(init.body), key: init.headers.apikey }; return new Response(JSON.stringify(d)); };
  const r = await calFeed("ABCD1234", { url: "https://db", key: "pk" }, "https://live.x/", ok, new Date("2026-12-14T20:00:00Z"));
  assert.equal(r.status, 200); assert.match(r.headers.get("content-type")!, /text\/calendar/);
  const body = await r.text();
  assert.equal(asked.u, "https://db/rest/v1/rpc/season_view"); assert.deepEqual(asked.body, { share: "ABCD1234" }); assert.equal(asked.key, "pk");
  assert.match(body, /X-WR-CALNAME:Fresno 16s \(FloorCall\)/); assert.match(body, /REFRESH-INTERVAL;VALUE=DURATION:PT1H/);
  assert.match(body, /DTSTART:20261227T080000/); assert.doesNotMatch(body, /Old/);
  assert.match(body, /https:\/\/live.x\/#\/t\/ABCD1234/);
  assert.equal((await calFeed("ABCD1234", { url: "https://db", key: "pk" }, "", (async () => new Response(JSON.stringify({ team: null }))) as any)).status, 404);
  assert.equal((await calFeed("../etc", { url: "https://db", key: "pk" }, "", ok)).status, 404);
  assert.equal((await calFeed("ABCD1234", { url: "https://db", key: "pk" }, "", (async () => { throw new Error("down"); }) as any)).status, 503);
});
