/** Replay a Film Room check file (AI film → "Save a check file") with today's code: no video, no detector.
 *  NODE_PATH=/opt/npm-tools/node_modules npx tsx scripts/filmcheck.ts "film check Central 2026-12-18.json" [--no-sound] [--json]
 * Prints, per rally: what the coach's phone read then, what the code reads now, how much of the time the ball was seen,
 * and the contact sounds, so a change to the reader can be checked against real gym film. */
import { readFileSync } from "node:fs";
import { rereadFilm } from "../src/film/auto/run";
import type { FrameSeen } from "../src/film/auto/pipeline";

const args = process.argv.slice(2), file = args.find((a) => !a.startsWith("--"));
if (!file) { console.error('usage: filmcheck.ts "film check ….json" [--no-sound] [--json]'); process.exit(1); }
const c = JSON.parse(readFileSync(file, "utf8"));
if (c.kind !== "floorcall-film-check") { console.error("not a FloorCall film check file"); process.exit(1); }
const seen: FrameSeen[][] = c.seen.map((fs: any[]) => fs.map((f) => ({ t: f.t, people: f.p.map((d: number[]) => ({ box: [d[0], d[1], d[2], d[3]], score: d[4] })), balls: f.b.map((b: number[]) => ({ x: b[0], y: b[1], r: b[2], s: b[3] })) })));
const hits: number[] = args.includes("--no-sound") ? [] : c.hits || [];
const now = rereadFilm(seen, c.corners, hits);
const line = (ts: any[]) => ts.map((t) => `${t.half ?? "?"} ${t.skill ?? "touch"}${t.heard ? "*" : ""}`).join(" → ") || "no touches";
if (args.includes("--json")) { console.log(JSON.stringify({ then: c.read, now: now.map((r) => ({ start: r.start, end: r.end, winner: r.winner, touches: r.touches })) }, null, 1)); process.exit(0); }
const frames = seen.reduce((a, f) => a + f.length, 0), withBall = seen.reduce((a, fs) => a + fs.filter((f) => f.balls.some((b) => b.s >= 0.3)).length, 0);
console.log(`check file from ${c.at} · ${String(c.ua || "").slice(0, 70)}`);
console.log(`video ${c.video.w}×${c.video.h}, read at ${c.video.fps} fps · ${frames} frames, ball seen in ${Math.round((withBall / Math.max(1, frames)) * 100)}% · ${hits.length} contact sounds${args.includes("--no-sound") ? " (ignored)" : ""}`);
if (c.note) console.log(`coach's note: "${c.note}"`);
const n = Math.max(now.length, c.read.length);
for (let i = 0; i < n; i++) {
  const a = c.read[i], b = now[i];
  console.log(`\nrally ${i + 1}  ${b ? `${b.start.toFixed(1)}–${b.end.toFixed(1)} s` : a ? `${a.start.toFixed(1)}–${a.end.toFixed(1)} s` : ""}  ball seen ${b ? Math.round(b.ballSeen * 100) + "%" : "?"}`);
  console.log(`  then: ${a ? line(a.touches) + (a.winner ? ` · ${a.winner} point` : "") : "(not read)"}`);
  console.log(`  now:  ${b ? line(b.touches) + (b.winner ? ` · ${b.winner} point` : "") : "(not read)"}`);
}
console.log(`\n* = found by its sound`);
