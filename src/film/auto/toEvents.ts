/** Reviewed film rallies → the match's own events (what a coach's taps would have made), so every stat, report and
 * clip works the same as a tracked match. A long break between rallies (over two and a half minutes) starts a new set,
 * and teams switch sides each set. Pure and unit tested. */
import type { MatchEvent } from "../../sports/volleyball/engine";
import { Half, playsOf, RallyRead, DraftPlay } from "./rally";

export const SET_BREAK = 150;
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
      const pl = who(ri, pi);
      out.push({ id: mk.id(), ts: mk.base + Math.round(p.vt * 1000), t: p.code, vt: Math.round(p.vt * 100) / 100, ...(pl ? { p: pl } : {}) } as MatchEvent);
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
