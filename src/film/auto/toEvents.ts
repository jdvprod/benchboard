/** Reviewed film rallies → the match's own events (what a coach's taps would have made), so every stat, report and
 * clip works the same as a tracked match. A long break between rallies (over two and a half minutes) starts a new set,
 * and teams switch sides each set. Pure and unit tested. */
import type { MatchEvent } from "../../sports/volleyball/engine";
import { Half, playsOf, RallyRead, DraftPlay } from "./rally";

export const SET_BREAK = 150;

/** Film court metres → the app's court (x 0–9, y 0–18, their side y < 9, ours y ≥ 9, each team's right on its right). */
export function toAppCourt(at: [number, number], us: Half): [number, number] {
  const [x, y] = us === "near" ? [at[0], 18 - at[1]] : [9 - at[0], at[1]];
  const c = (v: number, lo: number, hi: number) => Math.round(Math.max(lo, Math.min(hi, v)) * 10) / 10;
  return [c(x, -1.5, 10.5), c(y, -1.5, 19.5)];
}
const WHERE_IT_WENT = new Set(["K", "KT", "TA", "SA", "SI", "OK", "OA"]), WHERE_WE_PLAYED_IT = new Set(["P3", "P2", "P1", "P0", "D"]);
/** Where a play's ball went, for the same court charts a coach's taps feed: a serve or attack, where the other side
 * next played it (not the block: that's at the net); a pass or dig, where our player stood. Null when not seen
 * (an ace nobody touched, a kill nobody reached). */
export function landing(r: Pick<RallyRead, "touches">, p: Pick<DraftPlay, "code" | "touch">, us: Half): [number, number] | null {
  if (p.touch == null) return null;
  const T = r.touches, me = T[p.touch]; if (!me) return null;
  let at: [number, number] | undefined;
  if (WHERE_WE_PLAYED_IT.has(p.code)) at = me.at;
  else if (WHERE_IT_WENT.has(p.code)) { for (let j = p.touch + 1; j < T.length; j++) if (T[j].half && T[j].half !== me.half && T[j].skill !== "block") { at = T[j].at; break; } }
  return at ? toAppCourt(at, us) : null;
}
const flip = (h: Half): Half => (h === "near" ? "far" : "near");

/** Which set each rally is in, and which half we're on then (we start set 1 on `us1`). */
export function setsOf(rallies: Pick<RallyRead, "start" | "end">[], us1: Half): { set: number; us: Half }[] {
  let set = 1, us = us1;
  return rallies.map((r, i) => {
    if (i > 0 && r.start - rallies[i - 1].end > SET_BREAK) { set++; us = flip(us); }
    return { set, us };
  });
}

/** Every rally's plays for our side, given which half we're on in each. */
export function draftPlays(rallies: RallyRead[], us1: Half): { set: number; us: Half; plays: DraftPlay[] }[] {
  const s = setsOf(rallies, us1);
  return rallies.map((r, i) => ({ ...s[i], plays: playsOf(r, s[i].us) }));
}

/** The events to add: a new set where one starts (with who served first), then each kept play, with its player and
 * video time. `who` names the player for a play (rally index, play index), or null to leave it as a team play. */
export function toEvents(rallies: RallyRead[], us1: Half, who: (ri: number, pi: number) => string | null, keep: (ri: number) => boolean, mk: { id: () => string; base: number }): MatchEvent[] {
  const drafts = draftPlays(rallies, us1), out: MatchEvent[] = [];
  let set = 0;
  drafts.forEach((d, ri) => {
    if (!keep(ri)) return;
    if (d.set !== set) {
      set = d.set;
      const srv = rallies[ri].server;
      out.push({ id: mk.id(), ts: mk.base + Math.round(rallies[ri].start * 1000) - 1, t: "NS", serve: srv ? (srv === d.us ? "us" : "them") : "us" } as MatchEvent);
    }
    d.plays.forEach((p, pi) => {
      const pl = who(ri, pi), at = landing(rallies[ri], p, d.us);
      out.push({ id: mk.id(), ts: mk.base + Math.round(p.vt * 1000), t: p.code, vt: Math.round(p.vt * 100) / 100, ...(pl ? { p: pl } : {}), ...(at ? { x: at[0], y: at[1] } : {}) } as MatchEvent);
    });
  });
  return out;
}

/** The touch that won the rally, if the read knows who won: the winning side's last attack, serve, block or
 * overpass (a kill, an ace, a stuff block). -1 when the point came from the other side's error or isn't known. */
export function scoringTouch(r: Pick<RallyRead, "touches" | "winner">): number {
  if (!r.winner) return -1;
  for (let i = r.touches.length - 1; i >= 0; i--) {
    const t = r.touches[i]; if (t.half !== r.winner) continue;
    return t.skill === "attack" || t.skill === "serve" || t.skill === "block" || t.skill === "over" ? i : -1;
  }
  return -1;
}
