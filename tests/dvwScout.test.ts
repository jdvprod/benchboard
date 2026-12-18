import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDvw } from "../src/import/dvw";
import { comboName, hitOf, scoutKeys, scoutReport } from "../src/import/dvwScout";

// A DataVolley file of Central (visiting) against someone else. Code layout: team, jersey, skill, type, grade,
// combination (6–7), target, start zone, end zone, subzone, skill type, blockers (13).
let t = 10; const L = (code: string) => `${code};;;;;;;12.00.${String(t++ % 60).padStart(2, "0")};1;1;1;${t};;;;;;;`;
const rally = (pass: string, atk: string, end: string) => [L("*09SM+~~~16~~~"), L(`a05RM${pass}~~~16~~~`), L(atk), L(end)];
const DVW = [
  "[3DATAVOLLEYSCOUT]", "[3MATCH]", "11/02/2026;19.00.00;;;", "[3TEAMS]", "NOR;North;2;;", "CEN;Central;1;;", "[3SET]", "True;;;;25-21;",
  "[3PLAYERS-H]", "0;9;1;1;;;;;N-9;Ng;Ana;;;3;", "[3PLAYERS-V]", "1;5;1;1;;;;;C-5;Diaz;Lia;;;4;", "1;11;2;2;;;;;C-11;Ruiz;Eva;;;2;", "1;8;3;3;;;;;C-8;Ono;Mia;;;5;", "[3SCOUT]",
  // Lia (#5) off good passes: kills on X5 to zone 1, one on a pipe
  ...rally("#", "a05AH#X5~41~H2", "ap00:01"), ...rally("+", "a05AH#X5~41~H2", "ap00:02"), ...rally("#", "a05AH#XP~61~H1", "ap00:03"), ...rally("+", "a05AH+X5~45~H2", "*p01:03"),
  // off bad passes: blocked, error, a covered ball; the setter goes high outside
  ...rally("-", "a05AH/V5~45~H3", "*p02:03"), ...rally("/", "a05AH=V5~45~H2", "*p03:03"), ...rally("-", "a05AH!V5~41~H3", "*p04:03"), ...rally("-", "a11AH#V6~25~H1", "ap04:04"),
  // their passer #8 struggles
  L("*09SM+~~~15~~~"), L("a08RM=~~~15~~~"), L("*p05:04"), L("*09SM+~~~15~~~"), L("a08RM/~~~15~~~"), L("a05AH=V5~45~H2"), L("*p06:04"),
  L("*09SM+~~~15~~~"), L("a08RM-~~~15~~~"), L("a05AH!V5~45~H2"), L("*p07:04"),
  // transition: a dig, then #11 kills
  L("*09SM+~~~16~~~"), L("a05RM#~~~16~~~"), L("a05AH!X5~45~H2"), L("*09DM+"), L("*09AH+"), L("a08DM+"), L("a11AH#X6~25~H1"), L("ap07:05"),
  // their server #11: an ace and an error
  L("a11SM#~~~51~~~"), L("ap07:06"), L("a11SM=~~~~~~~~"), L("*p08:06"),
  "**1set;",
].join("\n");

test("scout report from their DataVolley file: hitters by pass, set call and blockers", () => {
  const r = scoutReport(parseDvw(DVW), "vis");
  assert.equal(r.team, "Central"); assert.equal(r.vs, "North"); assert.equal(r.sets, "21–25");
  const lia = r.hitters.find((h) => h.num === "5")!;
  assert.equal(lia.name, "Lia Diaz");
  assert.deepEqual(lia.all, { K: 3, E: 3, TA: 10 });
  assert.deepEqual(lia.byPass.good, { K: 3, E: 0, TA: 5 }, "kills off # and + passes");
  assert.deepEqual(lia.byPass.bad, { K: 0, E: 3, TA: 5 });
  assert.deepEqual(lia.byCombo.XP, { K: 1, E: 0, TA: 1 }); assert.equal(comboName("XP"), "Pipe");
  assert.deepEqual(lia.byBlock["3+"], { K: 0, E: 1, TA: 2 });
  assert.equal(Object.entries(lia.to).sort((a, b) => b[1] - a[1])[0][0], "5");
  const eva = r.hitters.find((h) => h.num === "11")!;
  assert.deepEqual(eva.byPass.none, { K: 1, E: 0, TA: 1 }, "a kill after a dig is transition");
  assert.ok(Math.abs(hitOf(lia.all)! - 0) < 1e-9);
});

test("scout report: the setter in and out of system, servers, passers, and what to tell the team", () => {
  const r = scoutReport(parseDvw(DVW), "vis");
  assert.equal(r.setter.in.X5, 4); assert.equal(r.setter.out.V5, 5);
  const s = r.servers.find((x) => x.num === "11")!; assert.equal(s.aces, 1); assert.equal(s.errors, 1);
  const p8 = r.passers.find((p) => p.num === "8")!; assert.equal(p8.n, 3); assert.equal(p8.errors, 1);
  const keys = scoutKeys(r);
  assert.ok(keys.some((k) => /#5 Lia is their go-to: 3 kills on 10 swings/.test(k)), keys.join(" | "));
  assert.ok(keys.some((k) => /drops from \.600 off a good pass to −\.600 off a bad one/.test(k)), keys.join(" | "));
  assert.ok(keys.some((k) => /their setter goes outside, high/.test(k)), keys.join(" | "));
});
