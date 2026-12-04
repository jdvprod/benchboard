import { test } from "node:test";
import assert from "node:assert/strict";
import { timeoutCall } from "../src/sports/volleyball/timeoutCall";

// a set in progress from a string of rally winners (u/t), with timeouts (T) where they were called
function live(seq: string, opt: { toUs?: number } = {}) {
  let us = 0, them = 0, srv: "us" | "them" = "us"; const rallies: any[] = [], log: any[] = [];
  for (const ch of seq) {
    if (ch === "T") { log.push({ id: "x", set: 1, kind: "to", v: "us" }); continue; }
    const w = ch === "u" ? "us" : "them"; rallies.push({ w, server: srv, us, them, end: "K" }); log.push({ id: "x", set: 1, kind: "stat", t: "K", w, us, them });
    if (w === "us") us++; else them++; srv = w;
  }
  const cur = { n: 1, us, them, serve: srv, target: 25, over: false, rallies, to: { us: opt.toUs ?? 0, them: 0 } } as any;
  return { sets: [cur], cur, log, wonUs: 0, wonThem: 0, need: 3, matchOver: false, firstTs: 0 } as any;
}

test("timeout call: a 4-0 run calls it, urgently", () => {
  const c = timeoutCall(live("ututuuttutututtttt".slice(0, 14) + "tttt"), { them: "Ridgeview" });
  assert.ok(c && c.run >= 4 && c.urgent, JSON.stringify(c)); assert.match(c!.text, /Ridgeview is on a \d–0 run/);
});

test("timeout call: quiet for a 2-0 run early, a set barely started, and once a timeout broke the run", () => {
  assert.equal(timeoutCall(live("uututt")), null);
  assert.equal(timeoutCall(live("ttt")), null);
  assert.equal(timeoutCall(live("uutututuuttTtt")), null, "a timeout two points ago: the run since is 2, early");
  assert.equal(timeoutCall(live("uuttuutttt", { toUs: 2 })), null, "none left");
});

test("timeout call: late in a close set, two straight that hurt are enough", () => {
  // 20-20 then they take two
  const seq = "tu".repeat(20) + "tt", c = timeoutCall(live(seq));
  assert.ok(c && c.run === 2 && c.now < c.before, JSON.stringify(c));
  assert.match(c!.text, /took the last 2 late/);
});
