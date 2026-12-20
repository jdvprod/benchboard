import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, replay } from "../src/sports/volleyball/engine";
import { sampleMatch, SAMPLE_ROSTER } from "../src/sports/volleyball/sample";
import { parseDvw, rotOf, toFloorCall } from "../src/import/dvw";
import { setterZone, toDvw } from "../src/import/dvwWrite";

const R = replay(sampleMatch(7, 0, { sets: 3, finished: true }), { bestOf: 5 });
const who = (id: string) => SAMPLE_ROSTER.find((p) => p.id === id) || null;
const text = toDvw({ date: "2026-12-19", team: "Clovis North", opp: "Buchanan", video: "match.mp4" }, R, who, (id) => (id.length % 7) + 10);

test("DataVolley export: sections, players, set scores", () => {
  for (const s of ["[3DATAVOLLEYSCOUT]", "[3MATCH]", "[3TEAMS]", "[3SET]", "[3PLAYERS-H]", "[3PLAYERS-V]", "[3VIDEO]", "[3SCOUT]"]) assert.ok(text.includes(s + "\r\n"), s);
  assert.match(text, /^12\/19\/2026;/m);
  const d = parseDvw(text);
  assert.deepEqual(d.teams, { home: "Clovis North", vis: "Buchanan" });
  assert.equal(d.date, "2026-12-19");
  assert.deepEqual(d.sets.map((s) => [s.home, s.vis]), R.sets.map((s) => [s.us, s.them]));
  assert.ok(d.players.home.some((p) => p.num === "7" && p.last === "Chen" && p.first === "Maya"));
  assert.match(d.video || "", /match\.mp4/);
});

test("DataVolley export: read back in, the box score and every point match", () => {
  const ids = Object.fromEntries(SAMPLE_ROSTER.map((p) => [p.num, p.id]));
  const c = toFloorCall(parseDvw(text), "home", (n) => ids[n] || null);
  assert.deepEqual(c.unknown, []);
  const R2 = replay(c.events as any, { bestOf: 5 });
  assert.deepEqual(R2.sets.map((s) => [s.us, s.them]), R.sets.map((s) => [s.us, s.them]), "every point, every set");
  const A = aggregate(R.sets), B = aggregate(R2.sets);
  for (const p of SAMPLE_ROSTER) {
    const a = A.ps[p.id], b = B.ps[p.id]; if (!a) continue;
    const se = (x: any) => (x?.SE || 0) + (x?.SEN || 0) + (x?.SEO || 0);
    assert.equal(se(b), se(a), `${p.first} serve errors (DataVolley doesn't split net and out)`);
    for (const k of ["K", "AE", "TA", "SA", "R3", "R2", "R1", "R0", "D", "AST"] as const) assert.equal((b as any)?.[k] ?? 0, (a as any)[k] ?? 0, `${p.first} ${k}`);
  }
  const blockPts = (X: typeof A) => Object.values(X.ps).reduce((a, p: any) => a + (p.BS || 0) + (p.BA || 0) / 2, 0);
  assert.equal(blockPts(B), blockPts(A), "block points: a two-person block goes out as one block point, the DataVolley way");
  assert.ok(c.hasVideo);
  assert.ok((c.events as any[]).some((e) => e.vt != null), "film times come along");
});

test("setter zones round-trip with the importer's rotation numbers", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((r) => rotOf(setterZone(r))), [1, 2, 3, 4, 5, 6]);
});
