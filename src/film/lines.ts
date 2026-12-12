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

/** Each hitter's swings from film (and "" for unnamed), on one side: kills, first-ball swings (off the serve receive,
 * the side-out) and transition swings (off a dig or free ball), and set tempo: seconds from the set to the swing,
 * where a set was seen (lower is a quicker set). */
export function setTempo(touches: NamedTouch[], side: "us" | "them" = "us"): { p: string; swings: number; avg: number | null; kills: number; fb: number; fbk: number; tr: number; trk: number }[] {
  const T = touches.slice().sort((a, b) => a.t - b.t), by = new Map<string, { n: number; timed: number; sum: number; kills: number; fb: number; fbk: number; tr: number; trk: number }>();
  T.forEach((a, i) => {
    if (a.s !== "attack" || a.h !== side) return;
    const k = a.p || "", x = by.get(k) || { n: 0, timed: 0, sum: 0, kills: 0, fb: 0, fbk: 0, tr: 0, trk: 0 };
    x.n++; if (a.w) x.kills++;
    // this possession's first touch: a pass makes it first ball; a dig or anything else, transition
    let j = i; while (j > 0 && T[j - 1].r === a.r && T[j - 1].h === side && a.t - T[j - 1].t < 4) j--;
    if (j < i && T[j].s === "receive") { x.fb++; if (a.w) x.fbk++; } else { x.tr++; if (a.w) x.trk++; }
    const s = T[i - 1];
    if (s && s.r === a.r && s.s === "set" && s.h === side) { const dt = a.t - s.t; if (dt > 0.2 && dt <= 3) { x.timed++; x.sum += dt; } } // a set-and-swing we can trust
    by.set(k, x);
  });
  return [...by].map(([p, x]) => ({ p, swings: x.n, avg: x.timed ? Math.round((x.sum / x.timed) * 100) / 100 : null, kills: x.kills, fb: x.fb, fbk: x.fbk, tr: x.tr, trk: x.trk })).sort((a, b) => b.swings - a.swings);
}

/** Ball speed from the film, per player on one side: serves and swings (with overpasses), fastest and average, in
 * m/s. "" is the not-yet-named. Speeds come from src/film/auto/speed.ts. */
export function speedTable(touches: NamedTouch[], side: "us" | "them" = "us"): { p: string; serve: { n: number; top: number; avg: number } | null; swing: { n: number; top: number; avg: number } | null }[] {
  const by = new Map<string, { s: number[]; a: number[] }>();
  for (const t of touches) {
    if (t.h !== side || !t.v) continue;
    const k = t.p || "", x = by.get(k) || { s: [], a: [] };
    if (t.s === "serve") x.s.push(t.v[0]); else if (t.s === "attack" || t.s === "over") x.a.push(t.v[0]); else continue;
    by.set(k, x);
  }
  const sum = (xs: number[]) => (xs.length ? { n: xs.length, top: Math.max(...xs), avg: Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 } : null);
  return [...by].map(([p, x]) => ({ p, serve: sum(x.s), swing: sum(x.a) })).sort((a, b) => Math.max(b.serve?.top || 0, b.swing?.top || 0) - Math.max(a.serve?.top || 0, a.swing?.top || 0));
}
