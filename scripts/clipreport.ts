/** Re-run the motion lab on a clip-check report (the file the Motion site's "Test the lab on a batch of clips" makes).
 *  NODE_PATH=/opt/npm-tools/node_modules npx tsx scripts/clipreport.ts report.json [--skill attack] [--rep 3]
 * Prints, per clip: what was expected, the reps found, and for each rep the analysis now (with today's code) next to
 * what the phone got, so a change to mechanics.ts can be checked against real clips. */
import { readFileSync } from "node:fs";
import { analyze, PoseFrame, Pt, Skill } from "../src/motion/mechanics";

const args = process.argv.slice(2), file = args.find((a) => !a.startsWith("--"));
const opt = (k: string) => { const i = args.indexOf("--" + k); return i >= 0 ? args[i + 1] : undefined; };
if (!file) { console.error("usage: clipreport.ts report.json [--skill attack] [--rep N]"); process.exit(1); }
const rep = JSON.parse(readFileSync(file, "utf8"));
if (rep.kind !== "floorcall-clip-check") { console.error("not a FloorCall clip-check report"); process.exit(1); }
const unpack = (fr: { t: number; k: (number | null)[] }[]): PoseFrame[] => fr.map((f) => {
  const k: (Pt | null)[] = []; for (let i = 0; i < f.k.length; i += 3) k.push(f.k[i] == null ? null : [f.k[i]!, f.k[i + 1]!, f.k[i + 2] ?? 1]); return { t: f.t, k };
});
let total = 0, okNow = 0, okThen = 0;
console.log(`report from ${rep.at} · ${rep.ua?.slice(0, 60) ?? ""}`);
for (const c of rep.clips) {
  console.log(`\n${c.name}  [${c.level || "level ?"}]  expected ${c.expected.skill}${c.expected.reps != null ? ` ×${c.expected.reps}` : ""}  ·  ${c.duration}s ${c.w}×${c.h} @${c.fps ?? "?"}fps  ·  body seen ${Math.round(c.seen * 100)}%${c.note ? `  ·  "${c.note}"` : ""}`);
  if (c.error) { console.log(`  couldn't read: ${c.error}`); continue; }
  console.log(`  reps found: ${c.found.length}${c.expected.reps != null && c.found.length !== c.expected.reps ? `  ← expected ${c.expected.reps}` : ""}  ${c.found.map((r: any) => `${r.kind}@${r.at}s`).join(" ")}`);
  c.reps.forEach((r: any, i: number) => {
    if (opt("rep") && +opt("rep")! !== i + 1) return;
    const fr = unpack(r.frames), sk = (opt("skill") || (c.expected.skill !== "auto" ? c.expected.skill : r.skill || r.tried?.[0]?.skill || "attack")) as Skill;
    const an = analyze(fr, sk, {}); total++; if (an.ok) okNow++; if (r.ok) okThen++;
    const work = an.metrics.filter((m) => m.status === "work").map((m) => m.id);
    console.log(`  rep ${i + 1} ${r.start}–${r.end}s ${sk}: phone ${r.ok ? "ok" : "FAILED (" + r.reason + ")"} · now ${an.ok ? `ok, score ${an.score}, jump ${an.jump != null ? Math.round(an.jump * 39.37) + " in" : "–"}, ${an.view}, quality ${an.quality != null ? Math.round(an.quality * 100) + "%" : "?"}${work.length ? `, to work on: ${work.join(", ")}` : ""}` : "FAILED (" + an.reason + ")"}`);
  });
}
console.log(`\nanalyzed: phone ${okThen}/${total}, now ${okNow}/${total}`);
