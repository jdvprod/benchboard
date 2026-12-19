/** Hitting by setter: each attack paired with the set that fed it, in the same rally. Coaches often tap the assist
 * after the kill, so the set can come just before or just after the swing; the nearest set (within two plays) counts.
 * Swings with no set tracked are counted apart. Pure, so it's unit tested. */
import type { LogEntry } from "./engine";

const ATTACK = new Set(["K", "KT", "TA", "AE", "AB"]), SET = new Set(["AST", "SATT", "BHE"]);
export interface HitLine { K: number; AE: number; TA: number; hitters: Record<string, { K: number; AE: number; TA: number }> }

export function hittingBySetter(logs: LogEntry[][]): Map<string, HitLine> {
  const out = new Map<string, HitLine>();
  for (const log of logs) {
    // split into rallies (a point ends one); an assist tapped right after the kill belongs to the rally that ended
    const rallies: Extract<LogEntry, { kind: "stat" }>[][] = []; let cur: Extract<LogEntry, { kind: "stat" }>[] = [], lastEnded = false;
    for (const l of log) {
      if (l.kind !== "stat") { if (l.kind === "set" || l.kind === "adj") { if (cur.length) rallies.push(cur); cur = []; lastEnded = false; } continue; }
      if (lastEnded && !cur.length && SET.has(l.t) && l.t !== "BHE" && rallies.length) { rallies[rallies.length - 1].push(l); continue; }
      cur.push(l); lastEnded = false;
      if (l.w) { rallies.push(cur); cur = []; lastEnded = true; }
    }
    if (cur.length) rallies.push(cur);
    for (const rally of rallies) rally.forEach((e, i) => {
      if (!ATTACK.has(e.t)) return;
      let setter = "";
      for (const d of [-1, 1, -2, 2]) { const x = rally[i + d]; if (x && SET.has(x.t) && x.p) { setter = x.p; break; } }
      const L = out.get(setter) || out.set(setter, { K: 0, AE: 0, TA: 0, hitters: {} }).get(setter)!;
      const h = (L.hitters[e.p || ""] ||= { K: 0, AE: 0, TA: 0 });
      L.TA++; h.TA++;
      if (e.t === "K" || e.t === "KT") { L.K++; h.K++; }
      if (e.t === "AE" || e.t === "AB") { L.AE++; h.AE++; }
    });
  }
  return out;
}

/** Front row vs back row hitting, from where each hitter stood in the lineup when they swung (fr on the log).
 * Swings from before lineups were tracked carry no row and are left out. */
export interface RowLine { K: number; AE: number; TA: number }
export function hittingByRow(logs: LogEntry[][]): { front: RowLine; back: RowLine; hitters: Record<string, { front: RowLine; back: RowLine }> } {
  const z = () => ({ K: 0, AE: 0, TA: 0 }), out = { front: z(), back: z(), hitters: {} as Record<string, { front: RowLine; back: RowLine }> };
  for (const log of logs) for (const l of log) {
    if (l.kind !== "stat" || !ATTACK.has(l.t) || l.fr == null) continue;
    const row = l.fr ? "front" : "back", h = (out.hitters[l.p || ""] ||= { front: z(), back: z() });
    for (const L of [out[row], h[row]]) { L.TA++; if (l.t === "K" || l.t === "KT") L.K++; if (l.t === "AE" || l.t === "AB") L.AE++; }
  }
  return out;
}
