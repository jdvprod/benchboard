/** Before and after: one of her saved reps next to today's, lined up on the moment that matters (contact, takeoff),
 * scaled to the same body size and turned to face the same way, so the two can be laid over each other. Pure. */
import type { Analysis, Metric, PoseFrame } from "./mechanics";

type Pt = [number, number, number?];
/** What's kept on the device for a saved rep: enough to replay and compare it, nothing else. */
export interface RepPose {
  id: string; at: string; skill: string; frames: { t: number; k: (Pt | null)[] }[];
  phases: { id: string; label: string; t: number }[]; hand: "L" | "R"; dir: number; bodyPx: number; ground: number | null; view: string;
  metrics: Pick<Metric, "id" | "label" | "text" | "value" | "status" | "group">[]; score: number | null; jump: number | null;
}

/** Packs a rep for keeping: joints to a tenth of a pixel, confidence to two places (about 40 kB for a 3 s clip). */
export function packRep(id: string, at: string, frames: PoseFrame[], a: Analysis): RepPose {
  const r1 = (v: number) => Math.round(v * 10) / 10, r2 = (v: number) => Math.round(v * 100) / 100;
  return {
    id, at, skill: a.test ? `${a.skill}:${a.test.kind}` : a.skill,
    frames: frames.map((f) => ({ t: Math.round(f.t * 1000) / 1000, k: f.k.map((p) => (p ? [r1(p[0]), r1(p[1]), r2(p[2] ?? 1)] as Pt : null)) })),
    phases: a.phases.map((p) => ({ id: p.id, label: p.label, t: p.t })), hand: a.hand, dir: a.dir || 1, bodyPx: a.bodyPx || 0, ground: a.ground ?? null, view: a.view,
    metrics: a.metrics.map((m) => ({ id: m.id, label: m.label, text: m.text, value: m.value, status: m.status, group: m.group })), score: a.score, jump: a.jump,
  };
}

/** The moment to line the two reps up on: the first of these both have. */
const ANCHORS = ["contact", "release", "takeoff", "peak", "landing", "plant"];
export function anchorOf(now: { id: string; t: number }[], then: { id: string; t: number }[]): { id: string; offset: number } {
  for (const id of ANCHORS) { const a = now.find((p) => p.id === id), b = then.find((p) => p.id === id); if (a && b) return { id, offset: b.t - a.t }; }
  for (const a of now) { const b = then.find((p) => p.id === a.id); if (b) return { id: a.id, offset: b.t - a.t }; }
  return { id: "", offset: 0 };
}

const hipOf = (k: (Pt | null)[]) => { const a = k[23], b = k[24]; return a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number] : a || b ? [(a || b)![0], (a || b)![1]] as [number, number] : null; };

/** Moves the earlier rep onto today's: same body size, same hip spot at the anchor, same facing. Returns a function
 * that gives the earlier pose at today's time t (in today's pixels), or null outside the earlier clip. */
export function overlayer(now: { frames: { t: number; k: (Pt | null)[] }[]; dir: number; bodyPx: number; phases: { id: string; t: number }[] }, then: RepPose) {
  const { id, offset } = anchorOf(now.phases, then.phases);
  const at = (fs: { t: number; k: (Pt | null)[] }[], t: number) => { let lo = 0, hi = fs.length - 1; if (hi < 0) return null; while (lo < hi) { const m = (lo + hi) >> 1; if (fs[m].t < t) lo = m + 1; else hi = m; } return lo > 0 && Math.abs(fs[lo - 1].t - t) < Math.abs(fs[lo].t - t) ? fs[lo - 1] : fs[lo]; };
  const ta = now.phases.find((p) => p.id === id)?.t ?? now.frames[0]?.t ?? 0;
  const hA = hipOf(at(now.frames, ta)?.k || []), hB = hipOf(at(then.frames, ta + offset)?.k || []);
  const s = now.bodyPx && then.bodyPx ? now.bodyPx / then.bodyPx : 1, flip = (now.dir || 1) !== (then.dir || 1) ? -1 : 1;
  const t0 = then.frames[0]?.t ?? 0, t1 = then.frames[then.frames.length - 1]?.t ?? 0;
  return {
    anchor: id, offset,
    poseAt(t: number): (Pt | null)[] | null {
      const tt = t + offset; if (tt < t0 - 1e-6 || tt > t1 + 1e-6 || !hA || !hB) return null;
      const f = at(then.frames, tt); if (!f) return null;
      return f.k.map((p) => (p ? [hA[0] + flip * (p[0] - hB[0]) * s, hA[1] + (p[1] - hB[1]) * s, p[2]] as Pt : null));
    },
  };
}

/** Then and now, metric by metric, for the ones both reps have. "better" compares the grades; a change with the same
 * grade is just a change. */
export function metricDiff(now: Pick<Metric, "id" | "label" | "text" | "value" | "status">[], then: RepPose["metrics"]) {
  const rank: Record<string, number> = { work: 0, ok: 1, good: 2 };
  return now.flatMap((m) => {
    const o = then.find((x) => x.id === m.id); if (!o || (o.value == null && m.value == null)) return [];
    const a = rank[o.status], b = rank[m.status];
    return [{ id: m.id, label: m.label, then: o.text, now: m.text, move: a == null || b == null || a === b ? (o.text === m.text ? "same" : "changed") : b > a ? "better" : "worse" } as const];
  });
}
