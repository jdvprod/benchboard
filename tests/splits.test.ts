import { test } from "node:test";
import assert from "node:assert/strict";
import { hittingBySetter } from "../src/sports/volleyball/splits";

const S = (t: string, p?: string, w: "us" | "them" | null = null) => ({ id: Math.random().toString(36), set: 1, kind: "stat" as const, t: t as any, p, w, us: 0, them: 0 });
test("each swing goes to the setter who fed it, set tapped before or after the kill", () => {
  const log = [
    S("P2", "lib"), S("AST", "sam"), S("K", "maya", "us"),          // set before
    S("P3", "lib"), S("K", "ava", "us"), S("AST", "sam"),           // the assist tapped just after the kill
    S("D", "lib"), S("SATT", "jo"), S("AE", "maya", "them"),
    S("P1", "lib"), S("TA", "ava"), S("D", "zoe"), S("K", "maya", "us"),
  ];
  const M = hittingBySetter([log as any]);
  assert.deepEqual([M.get("sam")!.K, M.get("sam")!.TA], [2, 2], "both kills, the assist tapped before and after");
  assert.deepEqual([M.get("jo")!.AE, M.get("jo")!.TA], [1, 1]);
  assert.equal(M.get("")!.TA, 2, "no set tracked: the last rally's two swings");
  assert.equal(M.get("jo")!.hitters.maya.AE, 1);
});
