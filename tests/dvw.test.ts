import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDvw, rotOf, toFloorCall, zoneSpot } from "../src/import/dvw";
import { replay, aggregate } from "../src/sports/volleyball/engine";

// a small match in DataVolley's format: home "Sample Team" (ours), visiting "Central"; video times in field 13
const L = (code: string, set: number, vt: number, hs = 1, vs = 4) => `${code};;;;;;;;10.00.${String(vt % 60).padStart(2, "0")};${set};${hs};${vs};1;${vt};;7;12;3;14;9;2;5;11;8;17;4;6;`;
const DVW = [
  "[3DATAVOLLEYSCOUT]", "FILEFORMAT: 2.0", "[3MATCH]", "11/23/2026;19.00.00;2026/2027;League;;;;;1;1;Z;0;", "[3TEAMS]", "SAM;Sample Team;1;Coach;Asst;;", "CEN;Central;0;Them Coach;;;",
  "[3MORE]", "[3SET]", "True;8-6;16-14;21-18;25-22;30;", "[3PLAYERS-H]", "0;7;1;1;;;;;SAM-7;Reyes;Maya;;;5;", "0;12;2;2;;;;;SAM-12;Lopez;Ava;;;2;", "0;3;3;3;;;;;SAM-3;Kim;Zoe;;;4;",
  "[3PLAYERS-V]", "1;5;1;1;;;;;CEN-5;Diaz;Lia;;;4;", "[3ATTACKCOMBINATION]", "[3VIDEO]", "Camera0=C:\\film\\central.mp4", "[3SCOUT]",
  L("*z1", 1, 10), L("az4", 1, 10),
  // rally 1: we serve, they pass, they kill  → them
  L("*07SM+~~~16~~~", 1, 12), L("a05RM-~~~16~~~", 1, 13), L("a05AH#~~~45~~~", 1, 15), L("ap00:01", 1, 17),
  // rally 2: they serve, Ava passes 3, Zoe sets, Maya kills → us (Zoe assists)
  L("a05SM+~~~51~~~", 1, 30), L("*12RM#~~~51~~~", 1, 31), L("*03ET#", 1, 32), L("*07AH#~~~41~~~", 1, 33), L("*p01:01", 1, 35),
  L("*z6", 1, 35),
  // rally 3: Maya serves an ace
  L("*07SM#~~~16~~~", 1, 50), L("*p02:01", 1, 52),
  // rally 4: a point the scout saw but no code explains (a net call) → us
  L("*07SM+~~~16~~~", 1, 70), L("*p03:01", 1, 75),
  // rally 5: we serve, their attack goes out → us (their error, #5)
  L("*07SM+~~~16~~~", 1, 90), L("a05AH=~~~45~~~", 1, 93), L("*p04:01", 1, 95),
  "**1set;;;;;;;;;1;;;;;;", 
].join("\n");

test("a DataVolley file: teams, players, set scores, video and every code line", () => {
  const d = parseDvw(DVW);
  assert.deepEqual(d.teams, { home: "Sample Team", vis: "Central" });
  assert.equal(d.date, "2026-11-23");
  assert.deepEqual(d.players.home.map((p) => [p.num, p.first, p.last]), [["7", "Maya", "Reyes"], ["12", "Ava", "Lopez"], ["3", "Zoe", "Kim"]]);
  assert.deepEqual(d.sets, [{ home: 25, vis: 22 }]);
  assert.match(d.video!, /central\.mp4/);
  assert.equal(d.lines.filter((l) => l.kind === "play").length, 11);
  assert.equal(d.lines.filter((l) => l.kind === "point").length, 5);
  assert.throws(() => parseDvw("not a scout file"), /DataVolley/);
});

test("it becomes a FloorCall match: our stats by player, their points against them, rotations and video times", () => {
  const d = parseDvw(DVW), ids: Record<string, string> = { "7": "maya", "12": "ava", "3": "zoe" };
  const c = toFloorCall(d, "home", (n) => ids[n] || null);
  assert.equal(c.opp, "Central"); assert.equal(c.rallies, 5); assert.deepEqual(c.unknown, []); assert.equal(c.hasVideo, true);
  const R = replay(c.events as any);
  assert.deepEqual([R.sets[0].us, R.sets[0].them], [4, 1], "the score the scout kept");
  const A = aggregate(R.sets);
  assert.equal(A.ps.maya.K, 1); assert.equal(A.ps.maya.SA, 1); assert.equal(A.ps.zoe.AST, 1); assert.equal(A.ps.ava.R3, 1);
  assert.equal(A.opp["5"]?.K, 1, "their #5's kill counts against them");
  const kill = (c.events as any[]).find((e) => e.t === "K");
  assert.equal(kill.vt, 33); assert.deepEqual([kill.x, kill.y], zoneSpot(1, "them"), "Maya's kill landed in their zone 1");
  assert.ok((c.events as any[]).some((e) => e.t === "UP"), "a point no code explains still counts");
});

test("from the other bench: the visiting team as ours", () => {
  const c = toFloorCall(parseDvw(DVW), "vis", (n) => (n === "5" ? "lia" : null));
  const R = replay(c.events as any), A = aggregate(R.sets);
  assert.deepEqual([R.sets[0].us, R.sets[0].them], [1, 4]);
  assert.equal(A.ps.lia.K, 1);
  assert.equal(c.opp, "Sample Team");
});

test("DataVolley's setter zones become FloorCall's rotation numbers", () => {
  assert.deepEqual([1, 6, 5, 4, 3, 2].map(rotOf), [1, 2, 3, 4, 5, 6]);
});
