/** Tournament days: our games (pool, bracket, work/ref duties), the pool's other results and the standings. Pure: unit tested. */

export interface TGame {
  id: string; stage: "pool" | "bracket" | "work"; round?: string; time?: string; court?: string; day?: string;
  /** Opponent, or for a work game the two teams we're reffing ("Team A vs Team B"). */
  opp: string;
  bestOf: number; scoring: string; // scoring like "25", "25c27", "21"
  matchId?: string;
  /** Who does which job on a work game: job → player ids. */
  crew?: Record<string, string[]>;
  /** The match id at the tournament's own site (AES), when the game came from there. */
  src?: string;
  /** The result the tournament site posted (our points first), for games nobody tracked here. */
  res?: [number, number][];
  /** Brackets: where we go next if we win or lose, from the tournament site. */
  next?: { win?: string; lose?: string };
}
export interface TOther { id: string; a: string; b: string; sets: [number, number][]; src?: string }
export interface Tournament {
  id: string; name: string; start: string; end?: string; site?: string;
  poolName?: string; poolTeams: string[]; bracketName?: string;
  games: TGame[]; others: TOther[]; createdAt: number;
  /** What families need the night before, shown on FloorCall Live. */
  info?: TInfo;
  /** Linked to the event on AES: the schedule refreshes from there, and families get alerts when it changes. */
  aes?: { /** "sw": SportWrench (OTTO EVENT); otherwise AES */ src?: "aes" | "sw"; key: string; division: string; team: string; teamName?: string; at?: number; watching?: boolean; /** the last schedule read, to tell what changed */ snap?: unknown };
  /** What changed on the schedule, newest first. */
  log?: { at: number; text: string }[];
}
export interface TInfo { arrive?: string; address?: string; jersey?: string; meet?: string; bring?: string; note?: string }
/** One of our played (or live) games, as the standings need it. */
export interface OurResult { opp: string; sets: [number, number][]; over: boolean }

export interface Standing { team: string; us?: boolean; w: number; l: number; sw: number; sl: number; pf: number; pa: number; matchPct: number | null; setPct: number | null; ptPct: number | null }

const key = (s: string) => s.trim().toLowerCase();
const pct = (a: number, b: number) => (a + b ? a / (a + b) : null);

/** Pool standings: match record, then set %, then point % (the usual club tiebreakers). Only finished matches count. */
export function standings(us: string, pool: string[], ours: OurResult[], others: TOther[]): Standing[] {
  const rows = new Map<string, Standing>();
  const row = (name: string, isUs = false) => { const k = isUs ? "\u0000us" : key(name); let r = rows.get(k); if (!r) { r = { team: name, us: isUs || undefined, w: 0, l: 0, sw: 0, sl: 0, pf: 0, pa: 0, matchPct: null, setPct: null, ptPct: null }; rows.set(k, r); } return r; };
  row(us, true); pool.filter((t) => t.trim()).forEach((t) => row(t));
  const add = (a: Standing, b: Standing, sets: [number, number][]) => {
    let wa = 0, wb = 0;
    for (const [x, y] of sets) { a.pf += x; a.pa += y; b.pf += y; b.pa += x; if (x > y) wa++; else if (y > x) wb++; }
    a.sw += wa; a.sl += wb; b.sw += wb; b.sl += wa;
    if (wa > wb) { a.w++; b.l++; } else if (wb > wa) { b.w++; a.l++; }
  };
  for (const r of ours) if (r.over && r.sets.length) add(row(us, true), row(r.opp), r.sets);
  for (const o of others) if (o.sets.length && o.a.trim() && o.b.trim()) add(row(o.a), row(o.b), o.sets);
  const out = [...rows.values()];
  for (const r of out) { r.matchPct = pct(r.w, r.l); r.setPct = pct(r.sw, r.sl); r.ptPct = pct(r.pf, r.pa); }
  const v = (x: number | null) => (x == null ? -1 : x);
  return out.sort((a, b) => b.w - a.w || a.l - b.l || v(b.setPct) - v(a.setPct) || v(b.ptPct) - v(a.ptPct) || a.team.localeCompare(b.team));
}

/** The next game to play: the first scheduled one (in time order) without a finished match. */
export function nextGame(t: Tournament, done: (matchId: string) => boolean): TGame | null {
  const order = (g: TGame) => (g.day || t.start) + " " + (g.time || "99:99");
  return t.games.filter((g) => g.stage !== "work" && !(g.matchId && done(g.matchId)) && !(!g.matchId && g.res?.length)).sort((a, b) => order(a).localeCompare(order(b)))[0] || null;
}

/** Is the tournament on (or around) this date? */
export const isOn = (t: Tournament, today: string) => today >= t.start && today <= (t.end || t.start);
export const sortGames = (t: Tournament) => t.games.slice().sort((a, b) => ((a.day || t.start) + (a.time || "99")).localeCompare((b.day || t.start) + (b.time || "99")));

/** The jobs on a work game, and how many of each. */
export const WORK_JOBS: [string, number][] = [["Down ref", 1], ["Scorekeeper", 1], ["Libero tracker", 1], ["Line judges", 2], ["Scoreboard", 1]];

/** How many work jobs each player has had (every tournament given), so duty is shared fairly. */
export function dutyCounts(ts: Tournament[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const t of ts) for (const g of t.games) if (g.stage === "work") for (const ids of Object.values(g.crew || {})) for (const id of ids) n.set(id, (n.get(id) || 0) + 1);
  return n;
}

/** Fill a work game's jobs with the players who have worked least so far (ties: the order given, then a seed so it rotates).
 *  Jobs already filled stay as they are; nobody gets two jobs on one game. */
export function fairCrew(g: TGame, players: string[], counts: Map<string, number>, seed = 0): Record<string, string[]> {
  const crew: Record<string, string[]> = {}, used = new Set<string>();
  for (const [job] of WORK_JOBS) { crew[job] = (g.crew?.[job] || []).filter((id) => players.includes(id)); crew[job].forEach((id) => used.add(id)); }
  const order = players.map((id, i) => ({ id, n: counts.get(id) || 0, k: (i + seed) % Math.max(1, players.length) })).sort((a, b) => a.n - b.n || a.k - b.k).map((x) => x.id);
  for (const [job, want] of WORK_JOBS) while (crew[job].length < want) { const id = order.find((x) => !used.has(x)); if (!id) break; crew[job].push(id); used.add(id); }
  for (const k of Object.keys(crew)) if (!crew[k].length) delete crew[k];
  return crew;
}

/** A plain-text update for families: what's next, where, and who's working. */
export function updateText(t: Tournament, done: (matchId: string) => boolean, name: (id: string) => string, clock: (t?: string) => string): string {
  const rest = sortGames(t).filter((g) => !(g.matchId && done(g.matchId)) && !(!g.matchId && g.res?.length));
  if (!rest.length) return `${t.name}: we're done for the day. Thanks for coming!`;
  const line = (g: TGame) => {
    const where = [clock(g.time), g.court ? `Court ${g.court}` : ""].filter(Boolean).join(", ");
    const what = g.stage === "work" ? `Work: ${g.opp}` : `${g.stage === "bracket" ? (g.round || "Bracket") + " " : ""}vs ${g.opp}`;
    const crew = g.stage === "work" && g.crew ? " (" + Object.entries(g.crew).map(([j, ids]) => `${j}: ${ids.map(name).join(", ")}`).join("; ") + ")" : "";
    return `${what}${where ? " at " + where : ""}${crew}`;
  };
  return [`${t.name} update`, ...rest.slice(0, 4).map((g) => "• " + line(g)), t.info?.jersey ? `Jersey: ${t.info.jersey}` : ""].filter(Boolean).join("\n");
}

/** A map search link for a gym address. */
export const mapUrl = (a: string) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(a);
