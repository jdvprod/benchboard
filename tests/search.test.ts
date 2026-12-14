import { test } from "node:test";
import assert from "node:assert/strict";
import { search, Hit } from "../src/app/search";

const items: Hit[] = [
  { kind: "Page", label: "Stats", to: "stats", words: "numbers hitting" },
  { kind: "Player", label: "#7 Maya Chen", to: "player/a" },
  { kind: "Player", label: "#12 Ava Lopez", to: "player/b" },
  { kind: "Match", label: "vs Buchanan", sub: "Oct 3, 2026", to: "stats", scope: "m:1" },
  { kind: "Opponent", label: "Buchanan", to: "matchup/o1" },
  { kind: "Tournament", label: "Far Western Qualifier", to: "tournament/t1" },
];
test("quick search ranks exact and prefix matches first, and every word must match", () => {
  assert.equal(search("maya", items)[0].label, "#7 Maya Chen");
  assert.equal(search("#12", items)[0].label, "#12 Ava Lopez");
  assert.deepEqual(search("buchanan", items).map((h) => h.kind), ["Opponent", "Match"], "the exact name first");
  assert.equal(search("hitting", items)[0].label, "Stats", "pages match their keywords");
  assert.equal(search("far qual", items)[0].kind, "Tournament");
  assert.deepEqual(search("maya lopez", items), []);
  assert.deepEqual(search("  ", items), []);
  assert.equal(search("oct 3", items)[0].kind, "Match", "matches by date");
});
