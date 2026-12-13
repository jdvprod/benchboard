import { test } from "node:test";
import assert from "node:assert/strict";
import { rotationMatchups } from "../src/sports/volleyball/matchups";

test("our rotation against theirs: the pairings we win and lose", () => {
  const R = [
    ...Array(7).fill({ rot: 1, rotB: 4, w: "us" }), { rot: 1, rotB: 4, w: "them" },
    ...Array(6).fill({ rot: 3, rotB: 2, w: "them" }), { rot: 3, rotB: 2, w: "us" },
    { rot: 5, rotB: 5, w: "them" }, { rot: 9, rotB: 1, w: "us" },
  ];
  const M = rotationMatchups(R);
  assert.deepEqual(M.grid[0][3], { w: 7, l: 1 });
  assert.deepEqual(M.best?.slice(0, 2), [1, 4]);
  assert.deepEqual(M.worst?.slice(0, 2), [3, 2]);
  assert.deepEqual(M.grid[4][4], { w: 0, l: 1 }, "counted, but too few to call best or worst");
});
