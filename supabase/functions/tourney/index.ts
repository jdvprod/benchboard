// Supabase Edge Function: a team's tournament schedule from AES (Advanced Event Systems) or SportWrench (OTTO EVENT),
// and alerts when it changes.
// Deploy: Dashboard → Edge Functions → New function "tourney", paste this file. Verify JWT off: it checks callers itself
//         (a signed-in account for reading schedules, a team coach for watching one, ALERTS_SECRET for the scheduler).
// Secrets: uses ALERTS_SECRET (same as the "alerts" function) and the VAPID keys (same as "notify") for phone alerts.
// Schedule (SQL Editor, once; pg_cron and pg_net on): see LAUNCH.md, "Tournament schedules (AES)".
//
// Reads only the public results pages (results.advancedeventsystems.com; eventslegacy.ottoevent.ai, formerly
// events.sportwrench.com), the same JSON those sites load. Nothing is written to them. A schedule is read at most once a minute per team, however many people ask.
//
// Actions (POST JSON):
//   { action: "event", link }                       → the event, its divisions, and any division/team in the link
//   { action: "teams", src, key, division }         → the division's teams (src: "aes" or "sw")
//   { action: "find", src, key, q }                 → teams in any division whose name or club has every word of q
//   { action: "schedule", src, key, division, team } → the team's schedule, normalised (see Snap)
//   { action: "watch", team_id, tournament_id, key, division, team, start, until, base } → a coach turns on alerts
//   { action: "unwatch", team_id, tournament_id }
//   { action: "ping" }                              → for the setup check: deployed, alert keys present, last scheduled check
//   { kind: "check" } with x-alerts-secret          → the scheduler: re-reads every watched schedule, alerts on changes

/* ---------- the normalised schedule (pure: unit tested, and used by the app) ---------- */
export interface SMatch {
  id: string; stage: "pool" | "bracket"; day?: string; time?: string; court?: string; round?: string;
  a?: string; aId?: string; b?: string; bId?: string; work?: string; workId?: string;
  sets: [number, number][]; done: boolean; aWon?: boolean;
  /** Pools: which pool (a team can play a pool each day; standings are for the latest). */
  group?: string;
  /** Brackets: where the winner and the loser go next ("10:00 AM, Court 6", "ref 12:00 PM, Court 8", "done"). */
  next?: { win?: string; lose?: string };
}
export interface Snap {
  event: string; site?: string; start?: string; end?: string;
  team: string; teamId: string; division?: string; pool?: string; poolTeams: string[]; matches: SMatch[];
}

/** The AES event key, division and team in a link from the AES site (or a bare key). */
export function parseAesLink(s: string): { key: string; division?: string; team?: string } | null {
  const t = String(s || "").trim();
  const k = /\/event\/([A-Za-z0-9_=-]{4,200})/.exec(t)?.[1] || (/^[A-Za-z0-9_=-]{8,200}$/.test(t) ? t : "");
  if (!k) return null;
  const d = /\/divisions?\/(-?\d{1,12})(?!\d)/.exec(t)?.[1], tm = /\/teams?\/(-?\d{1,12})(?!\d)/.exec(t)?.[1];
  return { key: k, division: d, team: tm };
}

const str = (x: unknown) => (typeof x === "string" ? x.trim() : typeof x === "number" ? String(x) : "");
const id = (x: unknown) => (x == null || x === "" ? undefined : String(x));
/** Sites add a seed or a region code in brackets after a name sometimes: "Coast 16 Navy (3)", "1United 12N Blue (NT)". */
export const teamName = (s: string) => s.replace(/\s*\((\d+|[A-Z]{2})\)\s*$/, "").trim();
/** AES times are the venue's own clock: "2026-07-01T15:00:00" → day and HH:MM, no time zone maths. */
export function when(v: unknown): { day?: string; time?: string } {
  const s = str(v), m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(s);
  return m ? { day: m[1], time: m[2] + ":" + m[3] } : /^\d{4}-\d{2}-\d{2}$/.test(s) ? { day: s } : {};
}
export const courtLabel = (s: string) => { const c = s.trim(); if (!c || /^no court$/i.test(c)) return undefined; const m = /^court\s*#?\s*(.+)$/i.exec(c); return m ? m[1] : c; };

/** One AES match object (from a pool sheet, a bracket, or a team's schedule) in our shape. */
export function matchOf(m: any, ctx: { stage: "pool" | "bracket"; play?: string }): SMatch | null {
  if (!m || typeof m !== "object" || m.MatchId == null) return null;
  const sets = (Array.isArray(m.Sets) ? m.Sets : []).map((s: any) => [s?.FirstTeamScore, s?.SecondTeamScore])
    .filter((s: any[]) => Number.isFinite(s[0]) && Number.isFinite(s[1]) && s[0] + s[1] > 0) as [number, number][];
  const court = courtLabel(str(m.Court?.Name) || str(m.CourtName) || str(m.ScheduledCourtText));
  const name = (p: "First" | "Second" | "Work") => teamName(str(m[p + "TeamName"]) || str(m[p + "TeamText"]) || str(m[p + "Team"]?.Name));
  const done = !!(m.FirstTeamWon || m.SecondTeamWon || m.HasOutcome);
  const roundName = [ctx.play, str(m.MatchShortName) || str(m.ShortName) || str(m.MatchFullName) || str(m.FullName)].filter(Boolean);
  return {
    id: String(m.MatchId), stage: ctx.stage, group: ctx.stage === "pool" ? ctx.play : undefined, ...when(m.ScheduledStartDateTime), court,
    round: ctx.stage === "bracket" ? roundName.join(" · ") || undefined : undefined,
    a: name("First") || undefined, aId: id(m.FirstTeamId), b: name("Second") || undefined, bId: id(m.SecondTeamId),
    work: name("Work") || undefined, workId: id(m.WorkTeamId), sets, done, aWon: done ? !!m.FirstTeamWon : undefined,
  };
}

/** Every match anywhere inside an AES answer (pool sheets, bracket trees, team schedules), keyed by its id.
 *  Objects with a PlayId and Roots are brackets; with Teams or Matches, pools. */
export function collect(x: unknown, out = new Map<string, SMatch>(), ctx: { stage: "pool" | "bracket"; play?: string } = { stage: "pool" }, depth = 0): Map<string, SMatch> {
  if (!x || typeof x !== "object" || depth > 40) return out;
  if (Array.isArray(x)) { for (const y of x) collect(y, out, ctx, depth + 1); return out; }
  const o = x as any;
  let c = ctx;
  if (o.PlayId != null && (o.Roots || o.Teams || o.Matches)) c = { stage: o.Roots ? "bracket" : "pool", play: str(o.FullName) || str(o.CompleteShortName) || ctx.play };
  if (o.Play && typeof o.Play === "object" && o.Play.PlayId != null) { const pn = str(o.Play.FullName) || str(o.Play.CompleteShortName); c = { stage: /\bpool\b/i.test(pn) ? "pool" : "bracket", play: pn || c.play }; }
  const m = matchOf(o, c);
  if (m) {
    const had = out.get(m.id);
    if (!had) out.set(m.id, m);
    else {
      // a match seen twice (pool sheet and team schedule): newer facts win, but a pool match stays a pool match
      const fresh = Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)));
      const stage = had.stage === "pool" ? "pool" : m.stage;
      out.set(m.id, { ...had, ...fresh, stage, round: stage === "pool" ? undefined : m.round || had.round } as SMatch);
    }
  }
  for (const [k, v] of Object.entries(o)) if (v && typeof v === "object" && k !== "Court" && k !== "Division") collect(v, out, c, depth + 1);
  return out;
}

/** What the app shows: our games and work duties, then the other pool matches (for the standings). */
export function ours(s: Snap): { games: SMatch[]; others: SMatch[] } {
  const me = s.teamId, nm = s.team.toLowerCase();
  const isUs = (tid?: string, name?: string) => (tid ? tid === me : !!name && name.toLowerCase() === nm);
  const games: SMatch[] = [], others: SMatch[] = [];
  for (const m of s.matches) {
    if (isUs(m.aId, m.a) || isUs(m.bId, m.b) || isUs(m.workId, m.work)) games.push(m);
    else if (m.stage === "pool") others.push(m);
  }
  // standings are for one pool: the one we play in last (day 2's pool, not day 1's)
  const ourPools = games.filter((m) => m.stage === "pool" && m.group && (m.aId === me || m.bId === me || (!m.aId && m.a?.toLowerCase() === nm) || (!m.bId && m.b?.toLowerCase() === nm)));
  const latest = ourPools.sort((x, y) => ((x.day || "") + (x.time || "")).localeCompare((y.day || "") + (y.time || ""))).pop()?.group;
  if (latest) { const keep = others.filter((m) => !m.group || m.group === latest); others.length = 0; others.push(...keep); }
  const k = (m: SMatch) => (m.day || "") + (m.time || "99");
  return { games: games.sort((x, y) => k(x).localeCompare(k(y))), others };
}

/** What changed for our team between two reads, in words for a phone alert. Score-only changes aren't news here. */
export function changes(prev: Snap | null, next: Snap, clock = (t?: string) => t || ""): string[] {
  if (!prev) return [];
  const before = new Map(ours(prev).games.map((m) => [m.id, m])), out: string[] = [];
  const me = next.teamId;
  const label = (m: SMatch) => {
    if (m.workId === me && m.aId !== me && m.bId !== me) return `Work: ${m.a || "TBD"} vs ${m.b || "TBD"}`;
    const opp = m.aId === me ? m.b : m.a;
    return (m.round ? m.round + " " : "") + "vs " + (opp || "TBD");
  };
  const at = (m: SMatch) => [clock(m.time), m.court ? "Court " + m.court : ""].filter(Boolean).join(" on ");
  for (const m of ours(next).games) {
    const p = before.get(m.id);
    if (!p) { if (!m.done) out.push(`New: ${label(m)}${at(m) ? " at " + at(m) : ""}`); continue; }
    before.delete(m.id);
    if (m.done) continue;
    const opp = (x: SMatch) => (x.aId === me ? x.b : x.a) || "";
    if (p.workId !== me && m.workId === me && m.aId !== me && m.bId !== me) out.push(`Work duty: ${m.a || "TBD"} vs ${m.b || "TBD"}${at(m) ? " at " + at(m) : ""}`);
    else if (opp(p) !== opp(m) && opp(m) && m.workId !== me) out.push(`Opponent set: ${label(m)}${at(m) ? " at " + at(m) : ""}`);
    if (p.court !== m.court && m.court) out.push(`Court change: ${label(m)} now on Court ${m.court}${m.time ? " at " + clock(m.time) : ""}`);
    else if (p.time !== m.time && m.time) out.push(`Time change: ${label(m)} now at ${clock(m.time)}${m.court ? " on Court " + m.court : ""}`);
    else if (p.day !== m.day && m.day) out.push(`Day change: ${label(m)} now on ${m.day}`);
  }
  for (const p of before.values()) if (!p.done) out.push(`Removed: ${label(p)}`);
  return out;
}

/* ---------- reading AES ---------- */
export const AES = "https://results.advancedeventsystems.com";
const KEY = /^[A-Za-z0-9_=-]{4,200}$/, NUM = /^-?\d{1,12}$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
type Get = (path: string) => Promise<any>;
const cache = new Map<string, { at: number; v: any }>();

export function getter(fetcher: (u: string, i?: RequestInit) => Promise<Response> = fetch, ttl = 60_000, hosts: string[] = [AES]): Get {
  return async (path: string) => {
    const hit = cache.get(hosts[0] + path); if (hit && Date.now() - hit.at < ttl) return hit.v;
    let last: unknown = null;
    for (const host of hosts) { // the first host, then any fallback (SportWrench moved to an OTTO EVENT address)
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
      try {
        const r = await fetcher(host + path, { headers: { accept: "application/json" }, signal: ctl.signal });
        if (!r.ok) { last = new Error("schedule site " + r.status); if (r.status === 404 || r.status >= 500) continue; throw last; }
        const v = await r.json(); cache.set(hosts[0] + path, { at: Date.now(), v }); if (cache.size > 500) cache.delete(cache.keys().next().value!);
        return v;
      } catch (e) { last = e; } finally { clearTimeout(t); }
    }
    throw last || new Error("schedule site unreachable");
  };
}
const quiet = async <T,>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };

export async function readEvent(get: Get, key: string) {
  if (!KEY.test(key)) throw new Error("bad key");
  const e = await get(`/api/event/${key}`);
  if (!e || typeof e !== "object") throw new Error("no event");
  const divisions = (Array.isArray(e.Divisions) ? e.Divisions : []).map((d: any) => ({ id: String(d.DivisionId), name: str(d.Name) || str(d.CodeAlias) })).filter((d: any) => NUM.test(d.id));
  return { name: str(e.Name), site: str(e.Location).split(" (")[0] || undefined, start: when(e.StartDate).day, end: when(e.EndDate).day, divisions };
}

export async function readTeams(get: Get, key: string, division: string): Promise<{ id: string; name: string; code?: string; club?: string }[]> {
  if (!KEY.test(key) || !NUM.test(division)) throw new Error("bad ids");
  const st = await quiet(get(`/odata/${key}/standings(dId=${division},cId=null,tIds=[])?$orderby=TeamName`));
  let rows: any[] = Array.isArray(st?.value) ? st.value : [];
  if (!rows.length) {
    const days = await quiet(get(`/api/event/${key}/division/${division}/playdays`));
    const d0 = when((Array.isArray(days) ? days : [])[0]?.DateTime).day;
    const plays = d0 ? await quiet(get(`/api/event/${key}/division/${division}/plays/${d0}`)) : null;
    rows = (Array.isArray(plays) ? plays : []).flatMap((p: any) => (Array.isArray(p?.Teams) ? p.Teams : []));
  }
  const seen = new Set<string>();
  return rows.map((t) => ({ id: id(t.TeamId) || "", name: teamName(str(t.TeamName) || str(t.TeamText)), code: str(t.TeamCode) || undefined, club: str(t.Club?.Name) || undefined }))
    .filter((t) => NUM.test(t.id) && t.name && !seen.has(t.id) && !!seen.add(t.id)).sort((a, b) => a.name.localeCompare(b.name));
}

/** A team's whole schedule: every day's pools and brackets in its division, plus AES's own team schedule pages. */
export async function readSchedule(get: Get, key: string, division: string, team: string): Promise<Snap> {
  if (!KEY.test(key) || !NUM.test(division) || !NUM.test(team)) throw new Error("bad ids");
  const ev = await readEvent(get, key);
  const base = `/api/event/${key}/division/${division}`;
  const days = await quiet(get(`${base}/playdays`));
  const dates = [...new Set((Array.isArray(days) ? days : []).map((d: any) => when(d?.DateTime).day).filter((d: any) => d && DAY.test(d)))].slice(0, 6) as string[];
  const all = new Map<string, SMatch>();
  let pool: string | undefined, poolTeams: string[] = [], teamNm = "";
  for (const day of dates) {
    const plays = await quiet(get(`${base}/plays/${day}`));
    for (const p of Array.isArray(plays) ? plays : []) {
      const teams: any[] = Array.isArray(p?.Teams) ? p.Teams : [];
      const mine = teams.find((t) => id(t.TeamId) === team);
      if (mine && p.PlayId != null && NUM.test(String(p.PlayId))) {
        teamNm = teamNm || teamName(str(mine.TeamName) || str(mine.TeamText));
        if (!p.Roots) { pool = str(p.FullName) || str(p.CompleteShortName) || pool; poolTeams = teams.filter((t) => id(t.TeamId) !== team).map((t) => teamName(str(t.TeamName) || str(t.TeamText))).filter(Boolean); }
        const sheet = !p.Roots ? await quiet(get(`/api/event/${key}/poolsheet/${p.PlayId}`)) : null;
        collect(sheet || p, all, { stage: p.Roots ? "bracket" : "pool", play: str(p.FullName) || undefined });
      } else if (p?.Roots) {
        // brackets list every match; keep the ones with us in them (playing or working)
        const found = collect(p, new Map(), { stage: "bracket", play: str(p.FullName) || undefined });
        for (const m of found.values()) if (m.aId === team || m.bId === team || m.workId === team) all.set(m.id, m);
      }
    }
  }
  for (const when_ of ["current", "future", "past", "work"]) collect(await quiet(get(`${base}/team/${team}/schedule/${when_}`)), all, { stage: "bracket" });
  // the team-schedule pages don't say pool or bracket: anything we already had from a pool sheet stays a pool match
  const fromPools = new Set<string>();
  for (const m of all.values()) if (m.stage === "pool") fromPools.add(m.id);
  const matches = [...all.values()].filter((m) => m.stage === "pool" || m.aId === team || m.bId === team || m.workId === team || fromPools.has(m.id));
  if (!teamNm) { const m = matches.find((x) => x.aId === team || x.bId === team); teamNm = (m?.aId === team ? m.a : m?.b) || ""; }
  return { event: ev.name, site: ev.site, start: ev.start, end: ev.end, team: teamNm, teamId: team, division, pool, poolTeams, matches };
}

/* ---------- SportWrench (now OTTO EVENT): the same public JSON its event pages load ---------- */
export const SW_HOSTS = ["https://eventslegacy.ottoevent.ai", "https://events.sportwrench.com"];
const SWID = /^[A-Za-z0-9]{4,40}$/;
/** A link from SportWrench / OTTO EVENT: #/events/<event>[/divisions/<division>[/teams/<team>]]. */
export function parseSwLink(s: string): { key: string; division?: string; team?: string } | null {
  const t = String(s || "").trim();
  if (!/sportwrench|ottoevent/i.test(t)) return null;
  const k = /\/events\/([A-Za-z0-9]{4,40})(?![A-Za-z0-9])/.exec(t)?.[1]; if (!k) return null;
  return { key: k, division: /\/divisions\/(\d{1,12})(?!\d)/.exec(t)?.[1], team: /\/teams\/(\d{1,12})(?!\d)/.exec(t)?.[1] };
}
/** SportWrench times are the venue's clock written as if UTC (8:00 AM at the venue = 08:00Z). */
export const swWhen = (ms: unknown): { day?: string; time?: string } => { const n = Number(ms); if (!isFinite(n) || n <= 0) return {}; const d = new Date(n).toISOString(); return { day: d.slice(0, 10), time: d.slice(11, 16) }; };
const mdy = (s: unknown) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(str(s)); return m ? `${m[3]}-${m[1]}-${m[2]}` : when(s).day; };
const swSets = (r: any): [number, number][] => { if (!r || typeof r !== "object") return []; const out: [number, number][] = []; for (let i = 1; i <= 5; i++) { const m = /^(\d+)\s*-\s*(\d+)$/.exec(str(r["set" + i])); if (m) out.push([+m[1], +m[2]]); } return out; };
const swCourt = (c: unknown) => { const s = str(c); if (!s) return undefined; const m = /\b(?:ct|court)\.?\s*#?\s*([A-Za-z0-9]+)\b/i.exec(s); return m ? m[1] : courtLabel(s); };

/** Where a bracket match's winner and loser go next, from SportWrench's "finishes" (a JSON string). */
export function swNext(f: unknown): { win?: string; lose?: string } | undefined {
  let o: any = f; if (typeof f === "string") { try { o = JSON.parse(f); } catch { return undefined; } }
  if (!o || typeof o !== "object") return undefined;
  const say = (x: any): string | undefined => {
    if (!x || typeof x !== "object") return undefined;
    const at = (n: any) => [str(n?.start_time_string), swCourt(n?.court) ? "Court " + swCourt(n?.court) : ""].filter(Boolean).join(", ");
    const play = x.next_match && (x.next_match.court || x.next_match.start_time_string) ? at(x.next_match) : "";
    const ref = x.next_ref && (x.next_ref.court || x.next_ref.start_time_string) ? "ref " + at(x.next_ref) : "";
    if (play || ref) return [play, ref].filter(Boolean).join(", then ");
    const end = str(x.next_match?.display_name) || str(x.next_ref?.display_name);
    return /complete|done|finish/i.test(end) ? "done for the day" : undefined;
  };
  const r = { win: say(o.Winner), lose: say(o.Loser) };
  return r.win || r.lose ? r : undefined;
}

/** One SportWrench match (pool sheet, bracket, or a team's own list) in our shape. */
export function swMatch(m: any, ctx: { stage: "pool" | "bracket"; play?: string }): SMatch | null {
  if (!m || typeof m !== "object" || !m.match_id) return null;
  const r = m.results && typeof m.results === "object" ? m.results : null;
  const done = !!(m.unix_finished || r?.winner || (r && (r.team1?.matches_won || r.team2?.matches_won)));
  const name = (x: unknown) => teamName(str(x)) || undefined;
  return {
    id: "sw:" + String(m.match_id), stage: ctx.stage, group: ctx.stage === "pool" ? ctx.play : undefined, ...swWhen(m.date_start), court: swCourt(m.court_name),
    round: ctx.stage === "bracket" ? [ctx.play, str(m.display_name)].filter(Boolean).join(" · ") || undefined : undefined,
    a: name(m.team1_name) || name(m.team1_temp_name) || name(m.team1_pool_name), aId: id(m.team1_roster_id), b: name(m.team2_name) || name(m.team2_temp_name) || name(m.team2_pool_name), bId: id(m.team2_roster_id),
    work: name(m.ref_team_name) || name(m.ref_name) || name(m.ref_pool_name), workId: id(m.ref_roster_id),
    sets: swSets(r), done, aWon: done ? str(r?.winner) === "1" || (r?.team1?.matches_won || 0) > (r?.team2?.matches_won || 0) : undefined,
    next: ctx.stage === "bracket" && !done ? swNext(m.finishes) : undefined,
  };
}

export async function readSwEvent(get: Get, key: string) {
  if (!SWID.test(key)) throw new Error("bad key");
  const e = await get(`/api/esw/${key}`);
  if (!e || typeof e !== "object" || !e.long_name && !e.name) throw new Error("no event");
  const ds = await quiet(get(`/api/esw/${key}/divisions`));
  const divisions = (Array.isArray(ds) ? ds : []).map((d: any) => ({ id: String(d.division_id), name: str(d.name) || str(d.short_name) })).filter((d: any) => NUM.test(d.id));
  const loc = Array.isArray(e.locations) && e.locations[0] ? str(e.locations[0].location_name) : "";
  return { name: str(e.long_name) || str(e.name), site: loc || [str(e.city), str(e.state)].filter(Boolean).join(", ") || undefined, start: mdy(e.date_start), end: mdy(e.date_end), divisions };
}
export async function readSwTeams(get: Get, key: string, division: string) {
  if (!SWID.test(key) || !NUM.test(division)) throw new Error("bad ids");
  const ts = await get(`/api/esw/${key}/divisions/${division}/teams`);
  const seen = new Set<string>();
  return (Array.isArray(ts) ? ts : []).map((t: any) => ({ id: id(t.roster_team_id) || "", name: teamName(str(t.team_name)), code: str(t.organization_code) || undefined, club: str(t.club_name) || undefined }))
    .filter((t: any) => NUM.test(t.id) && t.name && !seen.has(t.id) && !!seen.add(t.id)).sort((a: any, b: any) => a.name.localeCompare(b.name));
}
/** A team's schedule: its own match list (playing and reffing), then the full pool sheets and brackets it's in. */
export async function readSwSchedule(get: Get, key: string, division: string, team: string): Promise<Snap> {
  if (!SWID.test(key) || !NUM.test(team)) throw new Error("bad ids");
  const ev = await readSwEvent(get, key);
  const T = await get(`/api/esw/${key}/teams/${team}`);
  const all = new Map<string, SMatch>(), groups = new Map<string, { pool: boolean; name: string; short?: string }>();
  const parseList = (x: unknown) => { if (Array.isArray(x)) return x; try { const v = JSON.parse(str(x) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
  // the team's own list: upcoming (with the pool or bracket each is in) and results (grouped by pool or bracket)
  for (const m of Array.isArray(T?.upcoming) ? T.upcoming : []) {
    const pb = str(m.pool_bracket_id), pool = !!Number(m.is_pool), play = [str(m.round_name), str(m.pb_name)].filter(Boolean).join(" ");
    if (pb) groups.set(pb, { pool, name: play, short: str(m.pb_name) || undefined });
    // what the team's list says, until the pool sheet or bracket fills in both teams
    const me = teamName(str(T.team_name)), opp = teamName(str(m.opponent_team_name)) || undefined;
    const sides = m.match_type === "ref" ? { a: opp, work: me, workId: team } : m.match_type === "team2" ? { a: opp, b: me, bId: team } : { a: me, aId: team, b: opp };
    const base: SMatch = { id: "sw:" + m.match_id, stage: pool ? "pool" : "bracket", ...swWhen(m.date_start), court: swCourt(m.court_name), round: pool ? undefined : [play, str(m.display_name)].filter(Boolean).join(" · ") || undefined, sets: [], done: false, ...sides };
    all.set(base.id, base);
  }
  for (const g of Array.isArray(T?.results) ? T.results : []) {
    const pool = !!Number(g.is_pool), play = [str(g.round_name), str(g.pb_name)].filter(Boolean).join(" ");
    if (g.uuid) groups.set(str(g.uuid), { pool, name: play, short: str(g.pb_name) || undefined });
    for (const m of parseList(g.matches)) {
      const me = teamName(str(T.team_name)), opp = str(m.opponent_team_name), oid = m.opponent_team_id;
      // the list says whether we were team1, team2 or the ref; results are written team1-first
      const shaped = m.match_type === "ref" ? { team1_name: opp, team1_roster_id: oid, ref_team_name: me, ref_roster_id: team }
        : m.match_type === "team2" ? { team1_name: opp, team1_roster_id: oid, team2_name: me, team2_roster_id: team }
        : { team1_name: me, team1_roster_id: team, team2_name: opp, team2_roster_id: oid };
      const x = swMatch({ match_id: m.match_id, date_start: m.date_start, court_name: m.court_name, display_name: m.display_name, unix_finished: m.unix_finished, results: m.results, ...shaped }, { stage: pool ? "pool" : "bracket", play });
      if (x) all.set(x.id, x);
    }
  }
  // the full pool sheets (both teams of every match, for work duties and standings) and brackets
  let pool: string | undefined, poolTeams: string[] = [];
  for (const [uuid, g] of [...groups].slice(0, 8)) {
    if (!/^[0-9a-f-]{8,40}$/i.test(uuid)) continue;
    if (g.pool) {
      const P = await quiet(get(`/api/esw/${key}/pools/${uuid}`));
      const ms = [...(Array.isArray(P?.results) ? P.results : []), ...(Array.isArray(P?.upcoming_matches) ? P.upcoming_matches : [])];
      for (const m of ms) { const x = swMatch(m, { stage: "pool", play: g.name }); if (x) all.set(x.id, { ...all.get(x.id), ...x } as SMatch); }
      const names = new Set<string>(); for (const m of ms) for (const k of ["team1", "team2"]) if (m[k + "_roster_id"] != null && String(m[k + "_roster_id"]) !== team && str(m[k + "_name"])) names.add(teamName(str(m[k + "_name"])));
      if (ms.some((m) => String(m.team1_roster_id) === team || String(m.team2_roster_id) === team)) { pool = g.short || g.name || str(P?.display_name_short) || pool; /* "Pool A", not the code "R1PA" */ poolTeams = [...names]; }
    } else {
      const B = await quiet(get(`/api/esw/${key}/brackets/${uuid}/matches`));
      for (const m of Array.isArray(B?.matches) ? B.matches : []) {
        if (![m.team1_roster_id, m.team2_roster_id, m.ref_roster_id].map((x) => String(x)).includes(team)) continue;
        const x = swMatch({ ...m, ref_team_name: m.ref_team_name || m.ref_name }, { stage: "bracket", play: g.name }); if (x) all.set(x.id, { ...all.get(x.id), ...x } as SMatch);
      }
    }
  }
  return { event: ev.name, site: ev.site, start: ev.start, end: ev.end, team: teamName(str(T?.team_name)), teamId: team, division, pool, poolTeams, matches: [...all.values()] };
}

/** Which site a link or a stored watch is from, and its readers. */
export function sourceOf(link: string): "aes" | "sw" | null { return parseSwLink(link) ? "sw" : parseAesLink(link) ? "aes" : null; }
export const readers = (src: string, fetcher: (u: string, i?: RequestInit) => Promise<Response> = fetch, ttl = 60_000) => src === "sw"
  ? { get: getter(fetcher, ttl, SW_HOSTS), event: readSwEvent, teams: readSwTeams, schedule: readSwSchedule }
  : { get: getter(fetcher, ttl), event: readEvent, teams: readTeams, schedule: readSchedule };

/** Find a team by name or club across every division of an event (for a link to the whole event). */
export async function findTeams(R: ReturnType<typeof readers>, key: string, q: string, max = 12): Promise<{ id: string; name: string; club?: string; division: string; divisionName: string }[]> {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 0).slice(0, 5);
  if (!words.length || q.length > 60) return [];
  const ev = await R.event(R.get, key), out: { id: string; name: string; club?: string; division: string; divisionName: string }[] = [];
  const divs = ev.divisions.slice(0, 40);
  for (let i = 0; i < divs.length && out.length < max; i += 6) {
    const lists = await Promise.all(divs.slice(i, i + 6).map((d: any) => R.teams(R.get, key, d.id).then((ts: any[]) => ts.map((t) => ({ ...t, division: d.id, divisionName: d.name }))).catch(() => [])));
    for (const t of lists.flat()) if (words.every((w) => (t.name + " " + (t.club || "") + " " + (t.code || "")).toLowerCase().includes(w))) out.push({ id: t.id, name: t.name, club: t.club, division: t.division, divisionName: t.divisionName });
  }
  return out.slice(0, max);
}

/* ---------- the server ---------- */
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-alerts-secret", "access-control-allow-methods": "POST, OPTIONS" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const fmt = (t?: string) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const env = (k: string) => (globalThis as any).Deno?.env.get(k) || "";
  const URL_ = env("SUPABASE_URL"), SERVICE = env("SUPABASE_SERVICE_ROLE_KEY"), ANON = env("SUPABASE_ANON_KEY") || env("SUPABASE_PUBLISHABLE_KEY");
  const svc = { apikey: SERVICE, authorization: "Bearer " + SERVICE, "content-type": "application/json" };
  const rest = (path: string, init: RequestInit = {}) => fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...svc, ...(init.headers || {}) } });
  let b: any; try { b = await req.json(); } catch { return json(400, { error: "Bad request." }); }

  if (b?.kind === "check") {
    const secret = env("ALERTS_SECRET");
    if (!secret || req.headers.get("x-alerts-secret") !== secret) return json(403, { error: "no" });
    // the server's clock is UTC: a day either side covers every US time zone (a Pacific evening is already tomorrow in UTC),
    // and the night before, when brackets and first-day courts get posted
    const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    const ws: any[] = await rest(`tourney_watch?select=*&start=lte.${day(1)}&until=gte.${day(-1)}`).then((r) => r.json()).catch(() => []);
    let alerts = 0;
    for (const w of Array.isArray(ws) ? ws.slice(0, 60) : []) {
      const R = readers(w.src || "aes");
      const snap = await R.schedule(R.get, w.key, w.division, w.aes_team).catch(() => null);
      if (!snap || !snap.matches.length) continue;
      const said = changes(w.snapshot, snap, fmt);
      const log = said.length ? [...said.map((text) => ({ at: Date.now(), text })), ...(Array.isArray(w.changes) ? w.changes : [])].slice(0, 40) : w.changes;
      await rest(`tourney_watch?team_id=eq.${encodeURIComponent(w.team_id)}&tournament_id=eq.${encodeURIComponent(w.tournament_id)}`, { method: "PATCH", headers: { prefer: "return=minimal" }, body: JSON.stringify({ snapshot: snap, changes: log, checked_at: new Date().toISOString(), ...(said.length ? { changed_at: new Date().toISOString() } : {}) }) });
      if (said.length) alerts += await push(rest, w, snap.event || "Tournament", said);
    }
    return json(200, { watched: Array.isArray(ws) ? ws.length : 0, alerts });
  }

  // everything else: a signed-in FloorCall account (so this isn't an open relay to AES)
  const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON, authorization: req.headers.get("authorization") || "" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!who?.id) return json(401, { error: "Sign in to read tournament schedules." });
  try {
    if (b.action === "ping") {
      // for the setup check: is it deployed, can it send alerts, and when did the scheduler last check a schedule
      const last = await rest("tourney_watch?select=checked_at&checked_at=not.is.null&order=checked_at.desc&limit=1").then((r) => (r.ok ? r.json() : null)).catch(() => null);
      return json(200, { ok: true, table: Array.isArray(last), alerts: !!(env("ALERTS_SECRET") && env("VAPID_PUBLIC_KEY") && env("VAPID_PRIVATE_KEY")), checked: last?.[0]?.checked_at || null });
    }
    const src = b.src === "sw" ? "sw" : "aes", R = readers(src);
    if (b.action === "event") {
      const from = sourceOf(String(b.link || "")); if (!from) return json(400, { error: "That isn't an AES or SportWrench link." });
      const l = from === "sw" ? parseSwLink(b.link)! : parseAesLink(b.link)!, E = readers(from);
      return json(200, { ...l, src: from, ...(await E.event(E.get, l.key)) });
    }
    if (b.action === "teams") return json(200, { teams: await R.teams(R.get, String(b.key), String(b.division)) });
    if (b.action === "find") return json(200, { teams: await findTeams(R, String(b.key), String(b.q || "")) });
    if (b.action === "schedule") return json(200, await R.schedule(R.get, String(b.key), String(b.division), String(b.team)));
    if (b.action === "watch" || b.action === "unwatch") {
      const team = String(b.team_id || ""), tid = String(b.tournament_id || "");
      if (!team || !/^[\w-]{1,60}$/.test(tid)) return json(400, { error: "Missing tournament." });
      const can = await fetch(`${URL_}/rest/v1/rpc/can_edit`, { method: "POST", headers: { apikey: ANON, authorization: req.headers.get("authorization") || "", "content-type": "application/json" }, body: JSON.stringify({ t: team }) }).then((r) => (r.ok ? r.json() : false)).catch(() => false);
      if (can !== true) return json(403, { error: "Only the team's coaches can turn on schedule alerts." });
      const where = `team_id=eq.${encodeURIComponent(team)}&tournament_id=eq.${encodeURIComponent(tid)}`;
      if (b.action === "unwatch") { await rest(`tourney_watch?${where}`, { method: "DELETE" }); return json(200, { ok: true }); }
      const key = String(b.key), division = String(b.division), aes = String(b.team);
      if (!KEY.test(key) || !NUM.test(division) || !NUM.test(aes) || !DAY.test(String(b.start)) || !DAY.test(String(b.until || b.start))) return json(400, { error: "Missing event details." });
      const snap = await R.schedule(R.get, key, division, aes);
      const base = /^https:\/\/[a-z0-9.-]+(\/[\w./-]*)?$/i.test(String(b.base || "")) ? String(b.base) : "";
      const row = { team_id: team, tournament_id: tid, src, key, division, aes_team: aes, start: b.start, until: b.until || b.start, base, snapshot: snap, created_by: who.id, checked_at: new Date().toISOString() };
      const r = await rest("tourney_watch?on_conflict=team_id,tournament_id", { method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) });
      return r.ok ? json(200, { ok: true, snap }) : json(500, { error: "Couldn't save the alerts." });
    }
    if (b.action === "changes") {
      const team = String(b.team_id || ""), tid = String(b.tournament_id || "");
      const can = await fetch(`${URL_}/rest/v1/rpc/is_member`, { method: "POST", headers: { apikey: ANON, authorization: req.headers.get("authorization") || "", "content-type": "application/json" }, body: JSON.stringify({ t: team }) }).then((r) => (r.ok ? r.json() : false)).catch(() => false);
      if (can !== true) return json(403, { error: "Not on this team." });
      const w = await rest(`tourney_watch?select=changes,checked_at,changed_at&team_id=eq.${encodeURIComponent(team)}&tournament_id=eq.${encodeURIComponent(tid)}`).then((r) => r.json()).catch(() => []);
      return json(200, w?.[0] || { changes: [] });
    }
  } catch (e) {
    return json(502, { error: `${b.src === "sw" ? "SportWrench" : "AES"} didn't answer. Try again in a minute, or paste the schedule instead.`, detail: String((e as Error)?.message || e).slice(0, 80) });
  }
  return json(400, { error: "Unknown action." });
}

/** Phone alerts to everyone following the team on FloorCall Live (the same subscriptions as match starts). */
async function push(rest: (p: string, i?: RequestInit) => Promise<Response>, w: any, event: string, said: string[]): Promise<number> {
  const env = (k: string) => (globalThis as any).Deno?.env.get(k) || "";
  const pub = env("VAPID_PUBLIC_KEY"), priv = env("VAPID_PRIVATE_KEY"); if (!pub || !priv) return 0;
  const spec = ["npm:web-push", "3.6.7"].join("@"); // loaded only on the server, and only when there's news to send
  const webpush = (await import(spec)).default;
  webpush.setVapidDetails(env("VAPID_SUBJECT") || "mailto:notifications@example.com", pub, priv);
  const code = (await rest(`season_shares?select=code&team_id=eq.${encodeURIComponent(w.team_id)}&order=created_at.desc&limit=1`).then((r) => r.json()).catch(() => []))?.[0]?.code;
  const url = code && w.base ? `${w.base}#/t/${code}` : w.base || "/";
  const subs: any[] = await rest(`push_subs?select=endpoint,p256dh,auth&team_id=eq.${encodeURIComponent(w.team_id)}&starts=is.true`).then((r) => r.json()).catch(() => []);
  const body = JSON.stringify({ title: `Schedule update · ${event}`.slice(0, 120), body: said.slice(0, 3).join("\n").slice(0, 240) + (said.length > 3 ? `\n+${said.length - 3} more` : ""), url, tag: "tourney:" + w.tournament_id });
  let n = 0;
  await Promise.all((Array.isArray(subs) ? subs : []).map(async (s) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 3600 }); n++; }
    catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await rest(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: "DELETE" }); }
  }));
  return n;
}

if ((globalThis as any).Deno) (globalThis as any).Deno.serve(handle);
export { handle };
