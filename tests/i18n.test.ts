import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { ES } from "../src/lib/i18n";

test("every phrase on FloorCall Live has Spanish", () => {
  const dir = "src/live", missing: string[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".tsx") || x.endsWith(".ts"))) {
    const src = readFileSync(`${dir}/${f}`, "utf8");
    for (const m of src.matchAll(/\btr\("((?:[^"\\]|\\.)*)"/g)) { const k = JSON.parse(`"${m[1]}"`); if (!(k in ES)) missing.push(`${f}: ${k}`); }
  }
  assert.deepEqual([...new Set(missing)], []);
});
