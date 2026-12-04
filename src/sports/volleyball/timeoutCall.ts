/** When to call a timeout: the moments coaches call one, from the match as it stands. The other team on a run (four
 * straight, or three that cost a lot), or a smaller run late in a set that's slipping, judged by the set's win chance.
 * Never while the set's barely started, after a timeout already broke the run, or with none left. Pure. */
import type { Replay } from "./engine";
import { winSeries } from "./winprob";

export interface TimeoutCall { key: string; run: number; before: number; now: number; urgent: boolean; text: string }

export function timeoutCall(R: Replay, opt: { bestOf?: number; setTo?: number; cap?: number | null; them?: string } = {}): TimeoutCall | null {
  const c = R.cur; if (!c || c.over || R.matchOver || c.to.us >= 2 || c.rallies.length < 4) return null;
  // points since the last timeout in this set (either side's: a timeout already broke the run)
  const log = R.log.filter((e) => e.set === c.n); let lastTO = -1; log.forEach((e, i) => { if (e.kind === "to") lastTO = i; });
  const since = log.slice(lastTO + 1).filter((e) => e.kind === "stat" && e.w).length;
  let run = 0; for (let i = c.rallies.length - 1; i >= 0 && c.rallies[i].w === "them"; i--) run++;
  run = Math.min(run, since); if (run < 2) return null;
  const W = winSeries(R, opt), pts = W.pts.filter((p) => p.set === c.n);
  const now = pts[pts.length - 1]?.pSet ?? 0.5, before = pts.length > run ? pts[pts.length - 1 - run].pSet : 0.5, drop = before - now;
  const target = c.target || opt.setTo || 25, late = Math.max(c.us, c.them) >= target - 6;
  const call = run >= 4 || (run === 3 && (drop >= 0.1 || late)) || (run === 2 && late && drop >= 0.1 && now > 0.08 && now < 0.65);
  if (!call) return null;
  const pc = (p: number) => `${Math.round(p * 100)}%`, them = opt.them || "They", is = opt.them ? `${opt.them} is` : "They're";
  return { key: `${c.n}:${c.rallies.length}`, run, before, now, urgent: run >= 4 || drop >= 0.18,
    text: `${run >= 3 ? `${is} on a ${run}–0 run` : `${them} took the last ${run} late`}. Your chance to win the set: ${pc(before)} → ${pc(now)}.` };
}
