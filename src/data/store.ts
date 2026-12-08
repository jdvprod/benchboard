/**
 * App state. Everything is loaded into memory at start (a season of volleyball is small),
 * changes are written through to IndexedDB, and React re-renders from a version counter.
 */
import { useSyncExternalStore } from "react";
import * as db from "./db";
import { DEFAULT_SETTINGS, Drill, EventLog, Lineup, Match, Opponent, OppRoster, Player, PracticePlan, Prefs, Season, StoreName, StoreTypes, Team, Board } from "./model";
import { mergeLogs, MatchEvent, replay, Replay } from "../sports/volleyball/engine";

type Tables = { [K in StoreName]: Map<string, StoreTypes[K]> };

export const state = {
  ready: false,
  persistent: true,
  tables: Object.fromEntries(["teams", "seasons", "players", "matches", "logs", "opponents", "drills", "plans", "boards", "kv"].map((s) => [s, new Map()])) as Tables,
  prefs: loadPrefs(),
  toast: null as null | { msg: string; at: number; action?: { label: string; fn: () => void } },
};

/* ---------- subscriptions ---------- */
let version = 0;
const listeners = new Set<() => void>();
export function emit() { version++; listeners.forEach((l) => l()); }
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
/** Re-render when anything changes. */
export function useVersion() { return useSyncExternalStore(subscribe, () => version); }

/* ---------- ids and devices ---------- */
/** Device clock corrected to the server's, so plays from several coaches' phones merge in the right order. */
let clockOffset = 0;
export const now = () => Date.now() + clockOffset;
export function setClockOffset(ms: number) { clockOffset = Math.abs(ms) > 750 ? Math.round(ms) : 0; }
export const uid = (p = "") => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const DEVICE = (() => {
  let d: string | null = null;
  try { d = localStorage.getItem("bs-device"); } catch { /* ignore */ }
  if (!d) { d = "d" + Math.random().toString(36).slice(2, 9); try { localStorage.setItem("bs-device", d); } catch { /* ignore */ } }
  return d;
})();
let seq = 0;
export const eventId = () => DEVICE + "-" + Date.now().toString(36) + (seq++).toString(36);
export const isMine = (id: string) => id.startsWith(DEVICE + "-");

/* ---------- prefs (per device) ---------- */
function loadPrefs(): Prefs {
  // Light or dark only (light to start). The sidebar starts folded each time the app opens.
  try { const p = Object.assign({ theme: "dark", size: "normal", teamId: null }, JSON.parse(localStorage.getItem("bs-prefs") || "{}")); if (p.theme !== "light") p.theme = "dark"; p.navMini = true; return p; }
  catch { return { theme: "dark", size: "normal", teamId: null, navMini: true }; }
}
export function setPrefs(p: Partial<Prefs>) {
  state.prefs = { ...state.prefs, ...p };
  try { localStorage.setItem("bs-prefs", JSON.stringify(state.prefs)); } catch { /* ignore */ }
  emit();
}

/* ---------- generic table access ---------- */
export function all<K extends StoreName>(s: K): StoreTypes[K][] { return Array.from(state.tables[s].values()) as StoreTypes[K][]; }
export function get<K extends StoreName>(s: K, id: string | null | undefined): StoreTypes[K] | undefined { return id ? (state.tables[s].get(id) as StoreTypes[K] | undefined) : undefined; }
/** Cloud sync listens here: every local change (not ones that came from the cloud). */
export const hooks = { who: null as null | (() => string | null), change: null as null | ((s: StoreName, v: any, deleted: boolean) => void), paused: false, teamRemoved: null as null | ((teamId: string) => void), newOpponent: null as null | ((o: Opponent) => void),
  /** Film Room: extra fields for every new event of a match, e.g. { vt } the video time of the play */ extra: null as null | ((matchId: string) => Partial<MatchEvent> | null) };

export function save<K extends StoreName>(s: K, v: StoreTypes[K], silent = false, fromCloud = false) {
  if (!fromCloud) (v as any)._u = Math.max(now(), ((state.tables[s].get((v as any).id) as any)?._u || 0) + 1);
  (state.tables[s] as Map<string, StoreTypes[K]>).set((v as any).id, v);
  db.put(s, v);
  if (s === "logs") replayCache.delete((v as unknown as EventLog).matchId);
  if (!fromCloud && !hooks.paused) hooks.change?.(s, v, false);
  if (!silent) emit();
}
export function remove(s: StoreName, id: string, silent = false, fromCloud = false) {
  const v: any = state.tables[s].get(id);
  state.tables[s].delete(id); db.del(s, id);
  if (s === "logs" && v) replayCache.delete(v.matchId);
  if (!fromCloud && !hooks.paused && v) hooks.change?.(s, { ...v, _u: now() }, true);
  if (!silent) emit();
}
export function patch<K extends StoreName>(s: K, id: string, p: Partial<StoreTypes[K]>) {
  const v = get(s, id); if (!v) return;
  save(s, { ...(v as any), ...p });
}

export function toast(msg: string, action?: { label: string; fn: () => void }) { state.toast = { msg, at: Date.now(), action }; emit(); }
db.setStorageErrorHandler((m: string) => toast(m));

/* ---------- loading ---------- */
export async function init() {
  const data = await db.loadAll();
  state.persistent = await db.isPersistent();
  for (const s of Object.keys(data) as StoreName[]) for (const v of data[s]) (state.tables[s] as Map<string, any>).set(v.id, v);
  // migrate settings added in later versions
  for (const t of all("teams")) t.settings = { ...DEFAULT_SETTINGS, ...t.settings };
  if (state.prefs.teamId && !get("teams", state.prefs.teamId)) state.prefs.teamId = null;
  if (!state.prefs.teamId) state.prefs.teamId = all("teams").sort((a, b) => a.createdAt - b.createdAt)[0]?.id || null;
  state.ready = true;
  db.requestPersistence();
  emit();
}

/* ---------- selectors ---------- */
export const team = (): Team | undefined => get("teams", state.prefs.teamId);
export const teamPlayers = (teamId = state.prefs.teamId): Player[] => all("players").filter((p) => p.teamId === teamId).sort((a, b) => (+a.num || 0) - (+b.num || 0) || a.num.localeCompare(b.num));
export const activePlayers = (teamId = state.prefs.teamId) => teamPlayers(teamId).filter((p) => p.active);
export const player = (id: string | null | undefined) => get("players", id);
export const seasonsOf = (teamId = state.prefs.teamId): Season[] => all("seasons").filter((s) => s.teamId === teamId).sort((a, b) => b.createdAt - a.createdAt);
/** Seasons still in play (not finished), newest first. */
export const openSeasonsOf = (teamId = state.prefs.teamId): Season[] => seasonsOf(teamId).filter((s) => !s.archived);
/** Teams in the team list: everything but the archived ones (the one open now always shows, archived or not). */
export const liveTeams = (): Team[] => all("teams").filter((t) => !t.archived || t.id === state.prefs.teamId).sort((a, b) => a.createdAt - b.createdAt);
export const archivedTeams = (): Team[] => all("teams").filter((t) => !!t.archived).sort((a, b) => (b.archived || 0) - (a.archived || 0));
/** The team to open after this one is archived or deleted: a team still in play (a real one before the sample), or
 * none, which opens the new-team screen (the Archive stays a tap away there). */
export const nextTeamId = (leaving: string): string | null => (all("teams").find((x) => !x.archived && x.id !== leaving && !x.sample) || all("teams").find((x) => !x.archived && x.id !== leaving))?.id || null;
/** Retire a team or bring it back. Retiring the team that's open switches to another one still in play. */
export function archiveTeam(id: string, on: boolean) {
  const t = get("teams", id); if (!t) return;
  save("teams", { ...t, archived: on ? Date.now() : null });
  if (on && state.prefs.teamId === id) setPrefs({ teamId: nextTeamId(id) });
}
export function archiveSeason(id: string, on: boolean) { const s = get("seasons", id); if (s) save("seasons", { ...s, archived: on ? Date.now() : null }); }
export const matchesOf = (teamId = state.prefs.teamId): Match[] => all("matches").filter((m) => m.teamId === teamId).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
export const opponentsOf = (teamId = state.prefs.teamId): Opponent[] => all("opponents").filter((o) => o.teamId === teamId).sort((a, b) => a.name.localeCompare(b.name));
export const drillsOf = (teamId = state.prefs.teamId): Drill[] => all("drills").filter((d) => d.teamId === teamId).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
export const plansOf = (teamId = state.prefs.teamId): PracticePlan[] => all("plans").filter((p) => p.teamId === teamId).sort((a, b) => b.date.localeCompare(a.date));
export const currentMatch = (): Match | undefined => { const t = team(); return t ? get("matches", t.currentMatchId) : undefined; };
export const boardOf = (name: Board["name"], teamId = state.prefs.teamId): Board => get("boards", teamId + ":" + name) || { id: teamId + ":" + name, teamId: teamId || "", name, strokes: [] };

export function playerName(id: string | null | undefined, style: "short" | "full" | "first" = "short"): string {
  const p = player(id);
  if (!p) return "Removed player";
  if (style === "first") return p.first || p.last;
  const n = p.num ? `#${p.num} ` : "";
  if (style === "full") return `${n}${p.first} ${p.last}`.trim();
  return `${n}${p.first || p.last}`.trim();
}

/* ---------- events and replay ---------- */
export function logsOf(matchId: string): EventLog[] { return all("logs").filter((l) => l.matchId === matchId); }
export function eventsOf(matchId: string): MatchEvent[] { return mergeLogs(logsOf(matchId).map((l) => l.events)); }

const replayCache = new Map<string, { R: Replay; key: string }>();
export function replayOf(m: Match | undefined | null): Replay | null {
  if (!m) return null;
  const key = m.bestOf + "|" + (m.setTo || 25) + "|" + (m.cap || 0) + "|" + JSON.stringify(m.scrim);
  const hit = replayCache.get(m.id);
  if (hit && hit.key === key) return hit.R;
  const R = replay(eventsOf(m.id), { id: m.id, bestOf: m.bestOf, scrim: m.scrim, setTo: m.setTo, cap: m.cap });
  replayCache.set(m.id, { R, key });
  return R;
}

export function appendEvents(matchId: string, evs: Partial<MatchEvent>[]): MatchEvent | null {
  const id = matchId + "|" + DEVICE;
  const log = { ...(get("logs", id) || { id, matchId, device: DEVICE, events: [] }), ...stamp(matchId) };
  let ts = now();
  const lastTs = log.events.length ? log.events[log.events.length - 1].ts : 0;
  if (ts <= lastTs) ts = lastTs + 1;
  const more = hooks.extra ? hooks.extra(matchId) : null;
  const added = evs.map((e) => ({ ...more, ...e, id: e.id || eventId(), ts: e.ts || ts++ }) as MatchEvent);
  save("logs", { ...log, events: log.events.concat(added) });
  return added[added.length - 1] || null;
}
/** This device's name and job, written on its event log for the match. */
function stamp(matchId: string): Partial<EventLog> {
  const m = get("matches", matchId), job = m && m.kind === "match" && !m.scrim ? state.prefs.job || "all" : "all";
  return { by: hooks.who?.() || undefined, job, groups: job !== "score" && state.prefs.jobGroups?.length ? state.prefs.jobGroups : undefined, seen: now() };
}
/** Re-stamp this device's log after the job changes, so other coaches see it right away. */
export function stampLog(matchId: string) {
  const id = matchId + "|" + DEVICE, log = get("logs", id) || { id, matchId, device: DEVICE, events: [] };
  save("logs", { ...log, ...stamp(matchId) });
}
export function patchEvent(matchId: string, eventIdToPatch: string, p: Record<string, any>) {
  const log = get("logs", matchId + "|" + DEVICE); if (!log) return;
  save("logs", { ...log, events: log.events.map((e) => (e.id === eventIdToPatch ? ({ ...e, ...p } as MatchEvent) : e)) });
}
export function deleteEvent(matchId: string, ref: string) { appendEvents(matchId, [{ t: "DEL", ref } as any]); }

/** Change any event, including another coach's: delete it and add a copy at the same moment. */
export function replaceEvent(matchId: string, old: MatchEvent, p: Record<string, any>) {
  const copy: any = { ...old, ...p, id: eventId(), ts: old.ts };
  for (const k of Object.keys(copy)) if (copy[k] === undefined) delete copy[k];
  appendEvents(matchId, [{ t: "DEL", ref: old.id } as any, copy]);
}
/** Add a missed play just before another one. */
export function insertBefore(matchId: string, before: MatchEvent, e: Partial<MatchEvent>) {
  appendEvents(matchId, [{ ...e, ts: before.ts - 1 } as any]);
}

/** Undo the last thing this device recorded. */
export function undoLast(matchId: string): MatchEvent | null {
  const evs = eventsOf(matchId);
  for (let i = evs.length - 1; i >= 0; i--) {
    const e = evs[i];
    if (!isMine(e.id)) continue;
    if (e.t === "NS" && evs.filter((x) => x.t === "NS").length === 1) return null;
    deleteEvent(matchId, e.id);
    return e;
  }
  return null;
}

/* ---------- teams ---------- */
export function createTeam(p: { name: string; level?: string; color?: string; sample?: boolean; gender?: Team["gender"] }): Team {
  const t: Team = { id: uid("t"), name: p.name, level: p.level || "", ...(p.gender ? { gender: p.gender } : {}), color: p.color || "#2A78AE", createdAt: Date.now(), activeSeasonId: null, currentMatchId: null, settings: { ...DEFAULT_SETTINGS }, defLineup: null, sample: p.sample };
  const s: Season = { id: uid("s"), teamId: t.id, name: defaultSeasonName(), createdAt: Date.now() };
  t.activeSeasonId = s.id;
  save("seasons", s, true); save("teams", t, true);
  setPrefs({ teamId: t.id });
  return t;
}
export function defaultSeasonName(d = new Date()) { const m = d.getMonth(); return (m >= 6 ? "Fall " : m <= 1 ? "Winter " : "Spring ") + d.getFullYear(); }
/** The name for a new season that no season of this team already has: the current one, else the next on the
 * calendar (Fall 2026 → Spring 2027 → Fall 2027; Winter → Spring of the same year). */
export function nextSeasonName(teamId = state.prefs.teamId, d = new Date()): string {
  const taken = new Set(all("seasons").filter((s) => s.teamId === teamId).map((s) => s.name.trim().toLowerCase()));
  let name = defaultSeasonName(d);
  for (let i = 0; i < 8 && taken.has(name.toLowerCase()); i++) {
    const [w, y] = name.split(" "), yr = +y;
    name = w === "Fall" ? `Spring ${yr + 1}` : w === "Winter" ? `Spring ${yr}` : `Fall ${yr}`;
  }
  return name;
}

/** Removes a team from this device. A team synced to the cloud stays in the cloud for the other coaches. */
export function deleteTeam(teamId: string) {
  hooks.paused = true;
  for (const s of ["seasons", "players", "matches", "opponents", "drills", "plans", "boards"] as StoreName[])
    for (const v of all(s) as any[]) if (v.teamId === teamId) remove(s, v.id, true);
  const matchIds = new Set(all("matches").filter((m) => m.teamId === teamId).map((m) => m.id));
  for (const l of all("logs")) if (matchIds.has(l.matchId)) remove("logs", l.id, true);
  remove("teams", teamId, true);
  hooks.paused = false;
  hooks.teamRemoved?.(teamId);
  if (state.prefs.teamId === teamId) state.prefs.teamId = nextTeamId(teamId);
  setPrefs({ teamId: state.prefs.teamId });
}

export function deleteMatch(matchId: string) {
  for (const l of logsOf(matchId)) remove("logs", l.id, true);
  const m = get("matches", matchId);
  remove("matches", matchId, true);
  if (m) { const t = get("teams", m.teamId); if (t && t.currentMatchId === matchId) save("teams", { ...t, currentMatchId: null }, true); }
  emit();
}

import { localISO, todayISO } from "../lib/dates";
export { localISO, todayISO };

/** Saves a finished match from another app's file without touching the match being tracked. */
export function importMatch(o: { opp: string; date: string; bestOf: number; setTo?: number; site?: Match["site"]; event?: string; imported: NonNullable<Match["imported"]>; events: Partial<MatchEvent>[] }): Match {
  const t = team()!;
  const m: Match = {
    id: uid("m"), teamId: t.id, seasonId: t.activeSeasonId, kind: "match", opp: o.opp, date: o.date, bestOf: o.bestOf, setTo: o.setTo, cap: null, status: "done", site: o.site || "", event: o.event || "", notes: "",
    oppPlayers: [], scrim: null, filmStart: null, nextLu: null, report: "", reportAt: null, planId: null, createdAt: Date.now(), imported: o.imported,
  };
  save("matches", m, true);
  if (!o.imported.season) ensureOpponent(m.opp);
  appendEvents(m.id, o.events);
  return m;
}
export function newMatch(o: Partial<Match> & { serve?: "us" | "them"; events?: MatchEvent[]; lineup?: Lineup | null }): Match {
  const t = team()!;
  const prev = o.film ? undefined : currentMatch();
  if (prev && prev.status !== "done") save("matches", { ...prev, status: "done" }, true);
  const m: Match = {
    id: uid("m"), teamId: t.id, seasonId: t.activeSeasonId, kind: o.kind || "match", opp: o.opp || (o.kind === "match" || !o.kind ? "Opponent" : "Practice"),
    date: o.date || todayISO(), bestOf: o.bestOf || t.settings.bestOf, setTo: o.setTo, cap: o.cap ?? null, status: "live", site: o.site || "", event: o.event || "", notes: o.notes || "", ...(o.place ? { place: o.place } : {}),
    oppPlayers: o.oppPlayers || [], scrim: o.scrim || null, filmStart: null, nextLu: null, report: "", reportAt: null, planId: o.planId || null, createdAt: Date.now(), sample: o.sample, ...(o.film ? { film: true, video: o.video } : {}),
  };
  if (m.kind === "match") {
    const op = ensureOpponent(m.opp); if (op.logo) m.oppLogo = op.logo; else hooks.newOpponent?.(op);
    if (op.roster && Object.keys(op.roster).length) { m.oppRoster = op.roster; m.oppPlayers = [...new Set([...m.oppPlayers, ...Object.keys(op.roster)])]; }
  }
  save("matches", m, true);
  if (!o.film) save("teams", { ...t, currentMatchId: m.id }, true);
  const lu = o.lineup !== undefined ? o.lineup : m.kind === "match" ? t.defLineup : null;
  const first: any = { t: "NS", serve: o.serve || "us" };
  if (lu && lu.lu.length === 6) Object.assign(first, { lu: lu.lu.slice(), lib: lu.lib, lib2: lu.lib2 || null, libSrv: lu.libSrv });
  appendEvents(m.id, o.events || [first]);
  return m;
}

/** Save their roster on the opponent and on every match against them, so tracking and Live use it. */
export function setOppRoster(name: string, roster: OppRoster) {
  const o = ensureOpponent(name); patch("opponents", o.id, { roster });
  for (const m of all("matches").filter((x) => x.teamId === o.teamId && x.kind === "match" && oppKey(x.opp) === oppKey(o.name)))
    patch("matches", m.id, { oppRoster: roster, oppPlayers: [...new Set([...m.oppPlayers, ...Object.keys(roster)])] });
}
export const oppKey = (name: string) => name.toLowerCase().replace(/\(sample\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export function ensureOpponent(name: string): Opponent {
  const t = team()!; const k = oppKey(name);
  const ex = opponentsOf(t.id).find((o) => oppKey(o.name) === k);
  if (ex) return ex;
  const o: Opponent = { id: uid("o"), teamId: t.id, name: name.replace(/\s*\(sample\)/i, ""), notes: "", scout: "", scoutAt: null };
  save("opponents", o, true);
  hooks.newOpponent?.(o);
  return o;
}
/** An opponent's logo changed: past and live matches against them show it too. */
export function setOpponentLogo(id: string, logo: string | undefined) {
  const o = get("opponents", id); if (!o) return;
  patch("opponents", id, { logo, logoTried: Date.now() });
  for (const m of all("matches").filter((x) => x.teamId === o.teamId && x.kind === "match" && oppKey(x.opp) === oppKey(o.name))) patch("matches", m.id, { oppLogo: logo });
}

export function setTeamPatch(p: Partial<Team>) { const t = team(); if (t) save("teams", { ...t, ...p }); }
export function setSettings(p: Partial<Team["settings"]>) { const t = team(); if (t) save("teams", { ...t, settings: { ...t.settings, ...p } }); }
