/** Attack and serve lines, and set tempo, from the film reader's touches: where each swing or serve was played from
 * and where the other side next played it, on the app's court. Pure, so it's unit tested. */
import type { NamedTouch } from "./align";

export interface Line { from: [number, number]; to: [number, number]; h: "us" | "them"; p?: string; won: boolean; n?: number; t: number }

/** The touch that played this ball next on the other side (not a block at the net), in the same rally. */
const nextOther = (T: NamedTouch[], i: number) => {
  const a = T[i];
  for (let j = i + 1; j < T.length; j++) {
    const b = T[j];
    if (b.r !== a.r || b.t - a.t > 6) return null;
    if (b.h && b.h !== a.h && b.s !== "block") return b;
  }
  return null;
};

/** Lines for attacks (and overpasses) or serves; `side` and `who` filter, `set` limits to one set. */
export function linesOf(touches: NamedTouch[], kind: "attack" | "serve", o: { side?: "us" | "them" | "both"; who?: string; set?: number } = {}): Line[] {
  const T = touches.slice().sort((a, b) => a.t - b.t), out: Line[] = [];
  T.forEach((a, i) => {
    if (!a.c || !a.h || (kind === "attack" ? a.s !== "attack" && a.s !== "over" : a.s !== "serve")) return;
    if (o.side && o.side !== "both" && a.h !== o.side) return;
    if (o.who && a.p !== o.who) return;
    if (o.set && a.n !== o.set) return;
    const b = nextOther(T, i);
    if (!b?.c) return;
    out.push({ from: a.c, to: b.c, h: a.h, p: a.p, won: !!a.w, n: a.n, t: a.t });
  });
  return out;
}

/** Set tempo: seconds from the set to the swing, for each hitter (and "" for unnamed), on one side. Faster is lower. */
export function setTempo(touches: NamedTouch[], side: "us" | "them" = "us"): { p: string; swings: number; avg: number; kills: number }[] {
  const T = touches.slice().sort((a, b) => a.t - b.t), by = new Map<string, { n: number; sum: number; kills: number }>();
  T.forEach((a, i) => {
    if (a.s !== "attack" || a.h !== side || i === 0) return;
    const s = T[i - 1];
    if (s.r !== a.r || s.s !== "set" || s.h !== side) return;
    const dt = a.t - s.t; if (dt <= 0.2 || dt > 3) return; // not a set-and-swing we can trust
    const k = a.p || "", x = by.get(k) || { n: 0, sum: 0, kills: 0 };
    x.n++; x.sum += dt; if (a.w) x.kills++; by.set(k, x);
  });
  return [...by].map(([p, x]) => ({ p, swings: x.n, avg: Math.round((x.sum / x.n) * 100) / 100, kills: x.kills })).sort((a, b) => b.swings - a.swings);
}
