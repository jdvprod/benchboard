import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDvw } from "../src/import/dvw";
import { scoutReport, scoutKeys } from "../src/import/dvwScout";
import { parseQuery, matchQuery } from "../src/film/query";
import { parseScoutQuery } from "../src/film/scout";
import { hitsOf, keepHits } from "../src/film/contacts";
import { teamCalendar } from "../src/live/calendar";
import { check, RULES, naia } from "../src/recruit/eligRules";
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const junk = (n: number) => Array.from({ length: n }, () => String.fromCharCode(32 + Math.floor(rnd() * 95))).join("");
test("fuzz: DataVolley scout files", () => {
  const codes = ["*", "a"], sk = "SREABDFXZ", ev = "#=+!/-~?", parts = () => pick(codes) + String(Math.floor(rnd() * 120)).padStart(2, "0") + pick([...sk]) + pick([..."HMQTUNO~ "]) + pick([...ev]) + junk(Math.floor(rnd() * 12));
  let n = 0;
  for (let k = 0; k < 400; k++) {
    const lines = ["[3TEAMS]", junk(10), "[3SCOUT]"]; for (let i = 0; i < 80; i++) lines.push(rnd() < 0.1 ? pick(["*p", "ap", "**1set", "*z", "a"]) + junk(5) : parts() + ";" + junk(20).replace(/;/g, ",") + ";;;;;;;" + Math.floor(rnd() * 9));
    const d = parseDvw(lines.join(rnd() < 0.5 ? "\n" : "\r\n"));
    for (const side of ["home", "vis"] as const) { const r = scoutReport(d, side); scoutKeys(r); for (const h of r.hitters) assert.ok(h.all.K + h.all.E <= h.all.TA); n++; }
  }
  assert.ok(n > 0);
});
test("fuzz: film search words never throw, and a filter never matches nothing-shaped logs wrongly", () => {
  const words = ["Maya", "kills", "off", "a", "2", "pass", "medium", "bad", "in", "system", "rotation", "set", "#7", "aces", "vs", "Central", "out", "of", "transition", "errors", "blocks", "to", "5", "clutch", "free", "ball", "after", "dig", "their", "1", "3", "every", "point", "'s", "?", "!!", "—"];
  const roster = [{ id: "m", first: "Maya", last: "Lee", num: "7" }];
  for (let k = 0; k < 3000; k++) {
    const s = Array.from({ length: 1 + Math.floor(rnd() * 8) }, () => pick(words)).join(" ");
    const p = parseQuery(s, roster); matchQuery(p.q, { kind: "stat", t: "K", id: "x", set: 1, us: 1, them: 0 } as any);
    const sq = parseScoutQuery(s); if (sq.pass) assert.ok(sq.codes!.every((c) => ["K", "TA", "AE"].includes(c)), s);
    if (p.q.ctx) assert.ok(p.q.codes!.every((c) => ["K", "KT", "AE", "AB", "TA"].includes(c)), s + " → " + JSON.stringify(p.q.codes));
  }
});
test("fuzz: contact listener on silence, clipping noise, tiny and huge values", () => {
  for (const make of [() => 0, () => (rnd() - 0.5) * 2, () => (rnd() < 0.001 ? 1 : 0), () => 1e-9 * rnd(), () => (rnd() < 0.5 ? 1 : -1)]) {
    const x = new Float32Array(16000 * 3).map(make); const h = hitsOf(x, 16000);
    for (const v of h) assert.ok(Number.isFinite(v.t) && Number.isFinite(v.s)); keepHits(h, [{ start: 0, end: 3 }]);
  }
  assert.deepEqual(hitsOf(new Float32Array(0), 16000), []); assert.deepEqual(hitsOf(new Float32Array(10), 8000), []);
});
test("fuzz: calendar and eligibility with odd data", () => {
  const d: any = { team: { name: "Odd \"team\";\\, name\n", schedule: [{ id: "1", date: "2026-12-20", time: "", opp: "A,B;C\\D", site: "away", event: "x".repeat(300) }], tournaments: [{ id: "t", name: "T", site: "", start: "2026-12-21", games: [] }] }, practices: [{ id: "p", date: "2026-12-22", start: "", title: "" }] };
  assert.equal(teamCalendar(d, "u", "2026-12-01").length, 3);
  assert.equal(teamCalendar({ team: null } as any, "u", "2026-12-01").length, 0);
  for (let k = 0; k < 500; k++) {
    const cs: any[] = Array.from({ length: Math.floor(rnd() * 30) }, (_, i) => ({ id: "c" + i, name: "", subj: pick(["eng", "math", "sci", "soc", "other"]), year: pick([9, 10, 11, 12]), credit: pick([0, 0.5, 1, 1, 2]), grade: pick(["", "A", "B", "C", "D", "F"]), lab: rnd() < 0.3 }));
    for (const r of [RULES.d1, RULES.d2]) { const c = check(cs, r, rnd() < 0.5); assert.ok(c.total <= 16 + 1e-9 && c.total >= 0); if (c.gpa != null) assert.ok(c.gpa >= 0 && c.gpa <= 4); }
    naia({ gpa: rnd() * 5, act: Math.floor(rnd() * 40), topHalf: rnd() < 0.5 ? undefined : rnd() < 0.5 });
  }
});
