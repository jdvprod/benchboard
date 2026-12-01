/** Jumps counted from the plays a coach already tracks: every attack swing, every block, and every serve from a
 *  player marked as a jump server. It's a floor, not a sensor reading (approach jumps that didn't become a swing,
 *  blocks with no touch and setters' jump sets aren't in the stats), and it's labeled that way. Jump load is what
 *  wearables like VERT measure because it tracks with knee and back overuse, so it feeds the workload card. */
import type { LogEntry } from "./engine";

export const ATTACK_JUMPS = new Set(["K", "KT", "TA", "AE", "AB"]);
export const BLOCK_JUMPS = new Set(["BS", "BA", "BT", "BE"]);
export const SERVES = new Set(["SA", "SI", "SEN", "SEO", "SE"]);

export interface JumpLine { attack: number; block: number; serve: number; total: number }
const zero = (): JumpLine => ({ attack: 0, block: 0, serve: 0, total: 0 });

/** Counted jumps per player for one match's log. `jumpServers` are players who jump serve. */
export function jumpCounts(log: LogEntry[], jumpServers: Set<string>): Record<string, JumpLine> {
  const out: Record<string, JumpLine> = {};
  for (const l of log) {
    if (l.kind !== "stat" || !l.p) continue;
    const k = ATTACK_JUMPS.has(l.t) ? "attack" : BLOCK_JUMPS.has(l.t) ? "block" : SERVES.has(l.t) && jumpServers.has(l.p) ? "serve" : null;
    if (!k) continue;
    const r = (out[l.p] ||= zero()); r[k]++; r.total++;
  }
  return out;
}

/** Adds lines together (season totals). */
export function addJumps(a: Record<string, JumpLine>, b: Record<string, JumpLine>): Record<string, JumpLine> {
  const out: Record<string, JumpLine> = {};
  for (const src of [a, b]) for (const [id, l] of Object.entries(src)) { const r = (out[id] ||= zero()); r.attack += l.attack; r.block += l.block; r.serve += l.serve; r.total += l.total; }
  return out;
}
