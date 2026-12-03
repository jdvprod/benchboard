/** Finding the reps in a long clip (a hitting line, a serving drill, a set of block jumps): a quick, coarse pass of
 * the body tracking, then every time her feet leave the floor (a jump) or a hand goes well over her head with her
 * feet down (a standing serve or a reach) becomes a rep, with time before it for the approach and after it for the
 * landing. Pure. */
import type { PoseFrame, Pt } from "./mechanics";

export interface RepSpan { start: number; end: number; /** the moment that marks it: takeoff for a jump, the top of the swing otherwise */ at: number; kind: "jump" | "swing"; air?: number }

const ok = (p: Pt | null | undefined): p is Pt => !!p && (p[2] ?? 1) >= 0.3;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };

export function findReps(frames: PoseFrame[], opt: { before?: number; after?: number } = {}): RepSpan[] {
  const before = opt.before ?? 2.0, after = opt.after ?? 0.9, n = frames.length;
  if (n < 5) return [];
  // her size in the picture (shoulders to the lower ankle), and where her lower foot is, frame by frame
  const foot = frames.map((f) => { const a = f.k[27], b = f.k[28]; return ok(a) && ok(b) ? Math.max(a[1], b[1]) : ok(a) ? a[1] : ok(b) ? b[1] : NaN; });
  const head = frames.map((f) => (ok(f.k[0]) ? f.k[0][1] : NaN));
  const hand = frames.map((f) => { const a = f.k[15], b = f.k[16]; return ok(a) && ok(b) ? Math.min(a[1], b[1]) : ok(a) ? a[1] : ok(b) ? b[1] : NaN; });
  const size = frames.map((f, i) => { const a = f.k[11], b = f.k[12]; const sh = ok(a) && ok(b) ? (a[1] + b[1]) / 2 : NaN; return foot[i] - sh; });
  const body = median(size.filter((v) => Number.isFinite(v) && v > 0));
  if (!Number.isFinite(body)) return [];
  const dt = median(frames.slice(1).map((f, i) => f.t - frames[i].t)) || 1 / 30;
  // the floor: the lowest her feet get in the few seconds around each frame (a moving camera shifts it slowly)
  const W = Math.max(3, Math.round(3 / dt)), ground = foot.map((_, i) => { const w = foot.slice(Math.max(0, i - W), Math.min(n, i + W + 1)).filter(Number.isFinite).sort((a, b) => b - a); return w.length ? w[Math.floor(w.length * 0.1)] : NaN; });
  const air = foot.map((y, i) => Number.isFinite(y) && Number.isFinite(ground[i]) && ground[i] - y > 0.07 * body);
  const up = hand.map((y, i) => !air[i] && Number.isFinite(y) && Number.isFinite(head[i]) && head[i] - y > 0.22 * body);
  // runs of frames where it's true, at least `min` seconds long; runs closer than `join` seconds are one
  const runs = (on: boolean[], min: number, join: number) => {
    const out: [number, number][] = [];
    for (let i = 0; i < n; ) { if (!on[i]) { i++; continue; } let j = i; while (j + 1 < n && on[j + 1]) j++; out.push([i, j]); i = j + 1; }
    const merged: [number, number][] = [];
    for (const r of out) { const l = merged[merged.length - 1]; if (l && frames[r[0]].t - frames[l[1]].t < join) l[1] = r[1]; else merged.push([r[0], r[1]]); }
    return merged.filter(([a, b]) => frames[b].t - frames[a].t + dt >= min);
  };
  const jumps = runs(air, 0.15, 0.7).map(([a, b]) => ({ at: frames[a].t, kind: "jump" as const, air: frames[b].t - frames[a].t + dt, a: frames[a].t, b: frames[b].t }));
  const swings = runs(up, 0.08, 0.6)
    .map(([a, b]) => { let k = a; for (let i = a; i <= b; i++) if (hand[i] < hand[k]) k = i; return { at: frames[k].t, kind: "swing" as const, a: frames[a].t, b: frames[b].t }; })
    // a hand up just before or after a jump is part of that jump
    .filter((s) => !jumps.some((j) => s.b > j.a - 1.2 && s.a < j.b + 0.6));
  const all = [...jumps, ...swings].sort((x, y) => x.a - y.a), t0 = frames[0].t, t1 = frames[n - 1].t;
  return all.map((r, i) => {
    const prev = all[i - 1], next = all[i + 1];
    // the approach before, the landing after; never into the next rep
    const start = Math.max(t0, r.a - (r.kind === "jump" ? before : 1.4), prev ? (prev.b + r.a) / 2 : t0);
    const end = Math.min(t1, r.b + (r.kind === "jump" ? after : 0.8), next ? (r.b + next.a) / 2 : t1);
    return { start, end, at: r.at, kind: r.kind, ...(r.kind === "jump" ? { air: (r as any).air } : {}) };
  });
}

/** How steady a check is across reps: the spread of its values, against its typical size. Lower is steadier. */
export function spread(values: number[]): { mean: number; sd: number } | null {
  const v = values.filter(Number.isFinite); if (v.length < 2) return null;
  const mean = v.reduce((a, b) => a + b, 0) / v.length, sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1));
  return { mean, sd };
}
