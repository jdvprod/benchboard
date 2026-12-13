/** Benchmarks against other FloorCall teams at the same level. Teams opt in to share season totals (team numbers
 *  only, no names, no players); the server returns percentiles only once enough teams share. Pure: unit tested. */
import type { TeamMetrics } from "./metrics";

/** The comparison group for a team: level bucket plus girls/boys. Free-text levels ("16U Club", "Varsity") map to a few buckets. */
export function bucketOf(level: string | undefined, gender: string | undefined): string | null {
  const l = (level || "").toLowerCase(), g = gender === "boys" ? "b" : gender === "coed" ? "c" : "g";
  const u = /\b(1[0-8])\s*u\b|\b(1[0-8])s\b|\b(1[0-8])\s*(?:and|&)\s*under\b/.exec(l);
  if (u) { const n = +(u[1] || u[2] || u[3]); return `club${Math.max(12, Math.min(18, n))}-${g}`; }
  if (/frosh|freshman|9th/.test(l)) return `hs-fr-${g}`;
  if (/\bjv\b|junior varsity/.test(l)) return `hs-jv-${g}`;
  if (/varsity|high school|\bhs\b/.test(l)) return `hs-v-${g}`;
  if (/middle|junior high|\bms\b|7th|8th/.test(l)) return `ms-${g}`;
  if (/ncaa|\bd1\b|\bd2\b|\bd3\b|naia|juco|college|univ/.test(l)) return `college-${g}`;
  return null;
}
export function bucketLabel(b: string): string {
  const [lv, g] = [b.replace(/-[gbc]$/, ""), b.slice(-1)];
  const who = g === "b" ? "boys" : g === "c" ? "coed" : "girls";
  const m = /^club(\d+)$/.exec(lv);
  return m ? `${m[1]}U club ${who}` : lv === "hs-v" ? `varsity ${who}` : lv === "hs-jv" ? `JV ${who}` : lv === "hs-fr" ? `freshman ${who}` : lv === "ms" ? `middle school ${who}` : `college ${who === "girls" ? "women" : who === "boys" ? "men" : "coed"}`;
}

/** The numbers a team shares: team-level rates only. Keys and ranges are checked again on the server. */
export const BENCH_KEYS = ["hitting", "killPct", "sideOut", "earnedSO", "pointScoring", "passAvg", "serveIn", "aceErr", "digSuccess", "kps", "aps", "bps", "dps", "eps"] as const;
export type BenchKey = typeof BENCH_KEYS[number];
export const BENCH_LABEL: Record<BenchKey, string> = { hitting: "Hitting %", killPct: "Kill %", sideOut: "Side-out %", earnedSO: "Earned side-out %", pointScoring: "Point-scoring %", passAvg: "Pass average", serveIn: "Serves in", aceErr: "Ace : error", digSuccess: "Dig success", kps: "Kills per set", aps: "Aces per set", bps: "Blocks per set", dps: "Digs per set", eps: "Errors per set" };
export const LOWER_BETTER: Partial<Record<BenchKey, true>> = { eps: true };

export function benchRow(M: TeamMetrics): Partial<Record<BenchKey, number>> {
  const r: Partial<Record<BenchKey, number>> = {}, put = (k: BenchKey, v: number | null | undefined) => { if (v != null && isFinite(v)) r[k] = Math.round(v * 1000) / 1000; };
  put("hitting", M.hitting); put("killPct", M.killPct); put("sideOut", M.sideOut); put("earnedSO", M.earnedSO); put("pointScoring", M.pointScoring);
  put("passAvg", M.passAvg); put("serveIn", M.serveIn); put("aceErr", M.aceErr); put("digSuccess", M.digSuccess);
  if (M.perSet) { put("kps", M.perSet.K); put("aps", M.perSet.SA); put("bps", M.perSet.BLK); put("dps", M.perSet.D); put("eps", M.perSet.errors); }
  return r;
}

export interface Dist { n: number; p10: number; p25: number; p50: number; p75: number; p90: number }
/** Where a value sits among the group, 1–99 (interpolated between the server's percentile points). Higher is better
 *  for everything except errors, which flip. */
export function percentileOf(v: number, d: Dist, lowerBetter = false): number {
  const pts: [number, number][] = [[10, d.p10], [25, d.p25], [50, d.p50], [75, d.p75], [90, d.p90]];
  let p: number;
  if (v <= d.p10) p = d.p10 === d.p25 ? 10 : Math.max(1, 10 - (10 * (d.p10 - v)) / Math.max(1e-9, d.p25 - d.p10));
  else if (v >= d.p90) p = d.p90 === d.p75 ? 90 : Math.min(99, 90 + (10 * (v - d.p90)) / Math.max(1e-9, d.p90 - d.p75));
  else { p = 50; for (let i = 0; i < 4; i++) { const [a, x] = pts[i], [b, y] = pts[i + 1]; if (v >= x && v <= y) { p = y === x ? (a + b) / 2 : a + ((b - a) * (v - x)) / (y - x); break; } } }
  p = Math.round(Math.max(1, Math.min(99, p)));
  return lowerBetter ? 100 - p : p;
}
