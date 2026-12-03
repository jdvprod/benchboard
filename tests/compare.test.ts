import { test } from "node:test";
import assert from "node:assert/strict";
import { analyze } from "../src/motion/mechanics";
import { synthAttack } from "../src/motion/synth";
import { anchorOf, metricDiff, overlayer, packRep } from "../src/motion/compare";

test("before and after: an earlier rep, mirrored, shifted, smaller and later in its clip, lands on today's", () => {
  const now = synthAttack({ fps: 60 }), a = analyze(now, "attack", { heightM: 1.7 });
  // the same rep filmed facing the other way, at 80% size, 300 px over, starting 0.4 s later in the clip
  const W = 3200, then = now.map((f) => ({ t: f.t + 0.4, k: f.k.map((p) => (p ? [W - (p[0] * 0.8 + 300), p[1] * 0.8 + 50, p[2]] as [number, number, number] : null)) }));
  const b = analyze(then, "attack", { heightM: 1.7 });
  assert.equal(anchorOf(a.phases, b.phases).id, "contact");
  const packed = packRep("x", "2026-11-01", then, b), ov = overlayer({ frames: now, dir: a.dir || 1, bodyPx: a.bodyPx || 0, phases: a.phases }, packed);
  assert.ok(Math.abs(ov.offset - 0.4) < 0.03, String(ov.offset));
  let worst = 0;
  for (const f of now.slice(10, -10)) { const k = ov.poseAt(f.t); if (!k) continue; for (const j of [0, 11, 12, 15, 16, 23, 24, 27, 28]) { const p = k[j], q = f.k[j]; if (p && q) worst = Math.max(worst, Math.hypot(p[0] - q[0], p[1] - q[1])); } }
  assert.ok(worst < 0.06 * (a.bodyPx || 500), `worst ${worst.toFixed(1)} px`);
  assert.ok(JSON.stringify(packed).length < 120_000, "small enough to keep");
});

test("before and after: grades decide better and worse; unchanged reads as same", () => {
  const then = [{ id: "load", label: "Knee bend", text: "150°", value: 150, status: "work" as const }, { id: "reach", label: "Reach", text: "170°", value: 170, status: "good" as const }, { id: "jump", label: "Jump", text: "18 in", value: 0.45, status: "info" as const }];
  const now = [{ id: "load", label: "Knee bend", text: "120°", value: 120, status: "good" as const }, { id: "reach", label: "Reach", text: "170°", value: 170, status: "good" as const }, { id: "jump", label: "Jump", text: "20 in", value: 0.5, status: "info" as const }, { id: "new", label: "New", text: "x", value: 1, status: "ok" as const }];
  const d = metricDiff(now, then);
  assert.deepEqual(d.map((x) => [x.id, x.move]), [["load", "better"], ["reach", "same"], ["jump", "changed"]]);
});
