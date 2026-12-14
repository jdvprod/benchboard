/** A tournament linked to AES: fold a fresh schedule read into our games, keeping what the coach added here
 *  (work crews, started matches, formats, games typed by hand). Pure: unit tested. */
import { changes, ours, parseAesLink, Snap, SMatch, sourceOf } from "../../supabase/functions/tourney/index";
import { TGame, TOther, Tournament } from "./model";
import { norm } from "./paste";

export { parseAesLink, sourceOf };
export const siteName = (src?: string) => (src === "sw" ? "SportWrench" : "AES");
export type { Snap };

const short = (r?: string) => (r ? r.replace(/\bRound\s+\d+\s+/i, "").replace(/\bDivision\s+/i, "").replace(/\s{2,}/g, " ").trim().slice(0, 48) : undefined);

/** Our side of one AES match: the game kind, the opponent (or the two teams we work), and our sets once it's final. */
export function ourSide(m: SMatch, s: Snap): { stage: TGame["stage"]; opp: string; res?: [number, number][] } {
  const me = s.teamId, nm = norm(s.team);
  const isA = m.aId ? m.aId === me : !!m.a && norm(m.a) === nm, isB = m.bId ? m.bId === me : !!m.b && norm(m.b) === nm;
  if (!isA && !isB) return { stage: "work", opp: `${m.a || "TBD"} vs ${m.b || "TBD"}` };
  const res = m.done && m.sets.length ? m.sets.map(([x, y]) => (isA ? [x, y] : [y, x]) as [number, number]) : undefined;
  return { stage: m.stage, opp: (isA ? m.b : m.a) || "TBD", res };
}

/** The last schedule read is kept on this device (not in the tournament, which families' pages load). */
const SNAP = (id: string) => "fc-aes-snap-" + id;
export function lastSnap(id: string): Snap | null { try { return JSON.parse(localStorage.getItem(SNAP(id)) || "null"); } catch { return null; } }
export function keepSnap(id: string, s: Snap) { try { localStorage.setItem(SNAP(id), JSON.stringify(s)); } catch { /* full or private: next read just won't list changes */ } }

export function mergeAes(t: Tournament, s: Snap, def: { bestOf: number; scoring: string }, newId: () => string, now = Date.now(), clock?: (x?: string) => string, prev?: Snap | null): { t: Tournament; said: string[] } {
  const { games, others } = ours(s);
  const bySrc = new Map(t.games.filter((g) => g.src).map((g) => [g.src!, g]));
  let hand = t.games.filter((g) => !g.src);
  const out: TGame[] = [];
  for (const m of games) {
    const side = ourSide(m, s);
    let prev = bySrc.get(m.id);
    if (!prev) {  // a game the coach typed or pasted before linking: take it over rather than show it twice
      prev = hand.find((g) => g.stage === side.stage && norm(g.opp) === norm(side.opp) && (!g.time || !m.time || g.time === m.time));
      if (prev) hand = hand.filter((g) => g !== prev);
    }
    bySrc.delete(m.id);
    out.push({
      ...(prev || { id: newId(), bestOf: side.stage === "bracket" ? 3 : def.bestOf, scoring: def.scoring }),
      src: m.id, stage: side.stage, opp: side.opp, time: m.time, court: m.court, day: m.day,
      round: side.stage === "bracket" ? short(m.round) || prev?.round || "Bracket" : undefined,
      res: side.res,
      next: side.stage === "bracket" && !m.done ? m.next : undefined,
    });
  }
  // gone from AES: keep it only if it was already played or started here
  for (const g of bySrc.values()) if (g.matchId) out.push(g);
  const keptOthers = t.others.filter((o) => !o.src);
  const newOthers: TOther[] = others.filter((m) => m.a && m.b).map((m) => ({ id: "aes-" + m.id, src: m.id, a: m.a!, b: m.b!, sets: m.sets }));
  // a new pool (day 2's) replaces the old one's teams; the same pool adds any it didn't list before
  const pool = s.pool && t.poolName && s.pool !== t.poolName && s.poolTeams.length ? s.poolTeams.slice() : t.poolTeams.slice();
  for (const x of s.poolTeams) if (!pool.some((y) => norm(y) === norm(x))) pool.push(x);
  const prevSnap = prev !== undefined ? prev : (t.aes?.snap as Snap | undefined) || null;
  const said = prevSnap ? changes(prevSnap, s, clock) : [];
  const log = said.length ? [...said.map((text) => ({ at: now, text })), ...(t.log || [])].slice(0, 30) : t.log;
  return {
    said,
    t: {
      ...t,
      name: t.name || s.event, site: t.site || s.site, start: t.start || s.start || t.start, end: t.end || (s.end && s.end !== (t.start || s.start) ? s.end : undefined),
      poolName: s.pool || t.poolName, poolTeams: pool, games: [...hand, ...out], others: [...keptOthers, ...newOthers], log,
      aes: { ...(t.aes || { key: "", division: "", team: "" }), teamName: s.team || t.aes?.teamName, at: now, snap: undefined },
    },
  };
}

/** Is it worth checking AES again now? On the tournament's days (and the day before), every few minutes. */
export function due(t: Tournament, today: string, now = Date.now(), every = 3 * 60_000): boolean {
  if (!t.aes?.key) return false;
  const d = new Date(t.start + "T12:00"); d.setDate(d.getDate() - 1);
  const from = d.toISOString().slice(0, 10);
  return today >= from && today <= (t.end || t.start) && now - (t.aes.at || 0) >= every;
}
