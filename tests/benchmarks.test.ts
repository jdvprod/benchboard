import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketOf, bucketLabel, percentileOf } from "../src/sports/volleyball/benchmarks";

test("levels map to comparison groups", () => {
  assert.equal(bucketOf("16U Club", "girls"), "club16-g");
  assert.equal(bucketOf("Mizuno 17s", "girls"), "club17-g");
  assert.equal(bucketOf("Varsity", "boys"), "hs-v-b");
  assert.equal(bucketOf("JV", "girls"), "hs-jv-g");
  assert.equal(bucketOf("NCAA D3", "girls"), "college-g");
  assert.equal(bucketOf("Rec league", "coed"), null);
  assert.equal(bucketLabel("club16-g"), "16U club girls"); assert.equal(bucketLabel("college-b"), "college men");
});
test("percentile between the group's points; errors count lower-is-better", () => {
  const d = { n: 20, p10: 0.1, p25: 0.15, p50: 0.2, p75: 0.25, p90: 0.3 };
  assert.equal(percentileOf(0.2, d), 50); assert.equal(percentileOf(0.275, d), 83); assert.equal(percentileOf(0.5, d), 99); assert.equal(percentileOf(0.0, d), 1);
  assert.equal(percentileOf(0.25, d, true), 25);
});
