/** How much court each player covered, from the film reader's tracks: distance moved, top speed and where on our
 * side she spent her time (a heat map, 1 m squares). A track is one player followed through one rally; it belongs to
 * a player once she's named on it (by jersey number, by the coach, or from tracked stats). Feet go through the
 * court's homography, smoothed over a third of a second so detector jitter doesn't add phantom metres, and a step
 * faster than any person runs (a mix-up between two players) is left out. Pure, so it's unit tested. */
import { project, Hmg } from "../../motion/movement";
import type { Track } from "./tracker";
import type { Half } from "./rally";

export const HEAT = { cols: 9, rows: 11, y0: 9 } as const; // our side of the app's court: x 0–9, y 9–20 (past the end line for serving)
export interface Moves { d: number; sec: number; top: number; rallies: number; heat: number[] }

/** Film court metres → the app's court (ours at the bottom, y ≥ 9), as in toEvents.toAppCourt. */
const toApp = (x: number, y: number, us: Half): [number, number] => (us === "near" ? [x, 18 - y] : [9 - x, y]);

/** Feet positions of one track, in the app's court, smoothed. */
export function footPath(tr: Track, h: Hmg, us: Half, win = 0.33): { t: number; x: number; y: number }[] {
  const raw = tr.pts.filter((p) => !p.guess).map((p) => { const [fx, fy] = project(h, p.box[0] + p.box[2] / 2, p.box[1] + p.box[3]); const [x, y] = toApp(fx, fy, us); return { t: p.t, x, y }; });
  return raw.map((p) => { const w = raw.filter((q) => Math.abs(q.t - p.t) <= win / 2); return { t: p.t, x: w.reduce((s, q) => s + q.x, 0) / w.length, y: w.reduce((s, q) => s + q.y, 0) / w.length }; });
}

export function movesOf(rallies: { tracks: Track[] }[], h: Hmg, owner: (ri: number, track: number) => string | null, usOf: (ri: number) => Half): Record<string, Moves> {
  const out: Record<string, Moves> = {};
  rallies.forEach((r, ri) => {
    const seen = new Set<string>();
    for (const tr of r.tracks) {
      const p = owner(ri, tr.id); if (!p) continue;
      const P = footPath(tr, h, usOf(ri)); if (P.length < 3) continue;
      const m = (out[p] ||= { d: 0, sec: 0, top: 0, rallies: 0, heat: new Array(HEAT.cols * HEAT.rows).fill(0) });
      if (!seen.has(p)) { seen.add(p); m.rallies++; }
      for (let i = 1; i < P.length; i++) {
        const dt = P[i].t - P[i - 1].t, dd = Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y);
        if (dt <= 0 || dt > 0.6) continue; // a gap in the track: don't guess the path
        if (dd / dt > 9) continue; // faster than anyone runs: a mix-up, not a move
        m.d += dd; m.sec += dt;
        const c = Math.floor(P[i].x), rr = Math.floor(P[i].y - HEAT.y0);
        if (c >= 0 && c < HEAT.cols && rr >= 0 && rr < HEAT.rows) m.heat[rr * HEAT.cols + c] += dt;
      }
      // top speed: the most ground covered in any half second, so one jittery step can't set it
      for (let i = 0, j = 0; i < P.length; i++) {
        while (j < P.length && P[j].t - P[i].t < 0.5) j++;
        if (j >= P.length) break;
        const dt = P[j].t - P[i].t, dd = Math.hypot(P[j].x - P[i].x, P[j].y - P[i].y);
        if (dt > 0 && dt < 0.8 && dd / dt < 9) m.top = Math.max(m.top, dd / dt);
      }
    }
  });
  for (const m of Object.values(out)) { m.d = Math.round(m.d * 10) / 10; m.sec = Math.round(m.sec * 10) / 10; m.top = Math.round(m.top * 10) / 10; m.heat = m.heat.map((x) => Math.round(x * 10) / 10); }
  return out;
}
