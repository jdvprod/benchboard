/** Clips: every tracked play is a few seconds of the match video. Times come from when the play was entered,
 * lined up with "First serve at" on the Film card. Pure functions, so the app and FloorCall Recruit share them. */
import type { LogEntry, MatchEvent, Replay } from "../sports/volleyball/engine";
import { rallyOfPlays } from "./align";

export interface Clip { id: string; matchId: string; url: string; start: number; end: number; label: string; t: string; p?: string; date: string; opp: string; score?: string; set?: number }
export type VideoKind = "youtube" | "vimeo" | "file" | "local" | "other";

export const LOCAL = "local:"; // a video file on this device, never uploaded
export function videoKind(url: string): VideoKind {
  if (!url) return "other";
  if (url.startsWith(LOCAL) || url.startsWith("blob:")) return "local";
  try {
    const u = new URL(url, typeof location !== "undefined" ? location.href : "https://localhost/");
    if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$|youtube-nocookie\.com$/.test(u.hostname)) return "youtube";
    if (/(^|\.)vimeo\.com$/.test(u.hostname)) return "vimeo";
    if (/\.(mp4|webm|mov|m4v|ogv)$/i.test(u.pathname)) return "file";
  } catch { /* not a URL */ }
  return "other";
}
export function youtubeId(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.endsWith("youtu.be")) return u.pathname.slice(1).split("/")[0] || null;
    if (u.searchParams.get("v")) return u.searchParams.get("v");
    const m = u.pathname.match(/\/(?:embed|shorts|live)\/([\w-]{6,})/); return m ? m[1] : null;
  } catch { return null; }
}
export function vimeoId(url: string): string | null { const m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/); return m ? m[1] : null; }
/** Clips from this video can be shared on a public profile (a local file can't). */
export const shareable = (url: string) => ["youtube", "vimeo", "file"].includes(videoKind(url));

/** rally: each play's rally in the film, [start, end] seconds, once the whistle found the rallies (see align.ts). */
export interface FilmTiming { base: number; offset: number; ts: Map<string, number>; vt?: Map<string, number>; rally?: Map<string, [number, number]> }
const PAIRED = new Map<string, Map<string, [number, number]>>(); // the pairing, kept while nothing it used changed (Film Room redraws as the video plays)
export function filmTiming(m: { id?: string; filmStart?: number | null; videoOffset?: number; rallies?: { start: number; end: number }[] }, R: Replay, events: MatchEvent[]): FilmTiming {
  const ts = new Map(events.map((e) => [e.id, e.ts]));
  const vt = new Map(events.filter((e) => typeof e.vt === "number").map((e) => [e.id, e.vt as number]));
  const base = m.filmStart || R.firstTs || events[0]?.ts || 0, offset = m.videoOffset || 0;
  // a first serve time the coach set is a hint for the pairing; the default one is only a guess, so rhythm decides
  let rally: Map<string, [number, number]> | undefined;
  if (m.rallies?.length) {
    const rs = m.rallies, last = R.log[R.log.length - 1];
    const key = [m.id, rs.length, rs[0].start, rs[rs.length - 1].end, R.log.length, last?.id, m.filmStart, offset, vt.size].join("|");
    rally = PAIRED.get(key);
    if (!rally) { rally = rallyOfPlays(rs, R.log, ts, vt, m.filmStart ? base / 1000 - offset : undefined); if (PAIRED.size > 30) PAIRED.clear(); PAIRED.set(key, rally); }
  }
  return { base, offset, ts, vt, rally };
}
/** Seconds into the video for a play. Plays statted in Film Room carry their exact video time; plays tracked live
 * go by their rally once the whistle found it (a couple of seconds before its end whistle), else by when they were
 * entered. */
export const videoTime = (T: FilmTiming, id: string) => T.vt?.get(id) ?? (T.rally?.get(id) ? Math.max(T.rally.get(id)![0], T.rally.get(id)![1] - 4) : ((T.ts.get(id) ?? T.base) - T.base) / 1000 + T.offset);
/** The play's whole rally, serve whistle to end whistle, when known. */
export const rallyTime = (T: FilmTiming, id: string) => T.rally?.get(id) || null;

const HIGHLIGHT: Record<string, number> = { K: 5, KT: 5, SA: 5, BS: 5, BA: 4, BT: 2, D: 2, AST: 1, P3: 1 };
const NAMES: Record<string, string> = { K: "Kill", KT: "Kill off the block", SA: "Ace", BS: "Solo block", BA: "Block", BT: "Block touch", D: "Dig", CV: "Block cover", AST: "Set for a kill", P3: "Perfect pass", AE: "Attack error", AB: "Blocked", SEN: "Serve error", SEO: "Serve error", P0: "Shanked pass", DE: "Dig error", OK: "Their kill", OA: "Their ace", OE: "Their error" };
export const playName = (t: string, long?: string) => NAMES[t] || long || t;

/** Clips for the plays in `log` that pass `keep`, against the match video. lead/tail in seconds.
 * A play tracked live whose rally the whistle found is clipped as that whole rally (its tap time is only roughly
 * when it happened); `whole` clips every play that way, film-statted ones too. */
export function clipsFrom(m: { id: string; video?: string; date: string; opp: string }, T: FilmTiming, log: LogEntry[], keep: (l: LogEntry) => boolean, name: (l: LogEntry) => string, lead = 8, tail = 2, whole = false): Clip[] {
  if (!m.video) return [];
  const seen = new Map<string, Clip>();
  return log.filter((l) => (l.kind === "stat" || l.kind === "tag") && keep(l)).map((l) => {
    const at = videoTime(T, l.id), s = l as any, r = rallyTime(T, l.id), useRally = !!r && (whole || !T.vt?.has(l.id));
    const start = useRally ? r![0] : Math.max(0, Math.round((at - lead) * 10) / 10), end = useRally ? r![1] : Math.round((at + tail) * 10) / 10;
    const c: Clip = { id: m.id + ":" + l.id, matchId: m.id, url: m.video!, start, end, label: name(l), t: s.t || "TAG", p: s.p, date: m.date, opp: m.opp, score: s.w ? `${s.us}–${s.them}` : undefined, set: s.set };
    // two plays in one rally, each clipped as the rally: one clip that names both
    if (useRally) { const k = start + "-" + end, first = seen.get(k); if (first) { if (!first.label.includes(c.label)) first.label += " + " + c.label; return null; } seen.set(k, c); }
    return c;
  }).filter((c): c is Clip => !!c);
}

/** How much a play's moment matters: a point late in a close set counts more than one at 3–1. From the score after the
 * play ("24–23") and the set (set 5 goes to 15). 0 when the score isn't known. */
export function clutch(score?: string, set?: number): number {
  const m = score?.match(/(\d+)\D+(\d+)/); if (!m) return 0;
  const a = +m[1], b = +m[2], to = set === 5 ? 15 : 25, hi = Math.max(a, b), gap = Math.abs(a - b);
  let w = 0;
  if (hi >= to - 5) w += 1;            // the end of the set
  if (hi >= to - 2) w += 1;            // set point territory
  if (gap <= 2 && hi >= to - 8) w += 1; // close, once it matters
  if (hi >= to && gap <= 2) w += 0.5;  // extra points
  return w;
}

/** A player's best moments for a highlight reel, at most `max`: kills, aces and blocks first, then digs and great sets;
 * plays late in close sets move up; and the pick spreads across kinds of play and matches so a reel isn't twelve
 * of the same kill. Returned in the order they happened. */
export function highlightPick(clips: Clip[], max = 12): Clip[] {
  const pool = clips.map((c, i) => ({ c, i, w: (HIGHLIGHT[c.t] || 0) + clutch(c.score, c.set) * 0.8 })).filter((x) => HIGHLIGHT[x.c.t]);
  const out: typeof pool = [], kinds: Record<string, number> = {}, games: Record<string, number> = {};
  while (out.length < max && pool.length) {
    let bi = 0, bv = -Infinity;
    pool.forEach((x, k) => { const v = x.w - 0.7 * (kinds[x.c.t] || 0) - 0.35 * (games[x.c.matchId] || 0); if (v > bv || (v === bv && x.i < pool[bi].i)) { bv = v; bi = k; } });
    const [x] = pool.splice(bi, 1); out.push(x); kinds[x.c.t] = (kinds[x.c.t] || 0) + 1; games[x.c.matchId] = (games[x.c.matchId] || 0) + 1;
  }
  return out.sort((a, b) => a.i - b.i).map((x) => x.c);
}

export const clock = (sec: number) => { let s = Math.max(0, Math.round(sec)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); s %= 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); };

/** Her plays the film reader saw and named (by jersey number or from tracked stats) that aren't already a tracked
 * play: the kills, aces and stuff blocks, and her digs. */
export function filmTouchClips(m: { id: string; video?: string; date: string; opp: string; touches?: { t: number; s: string; h: string | null; p?: string; w?: true; n?: number }[] }, id: string, have: Clip[]): Clip[] {
  if (!m.video) return [];
  const pick: Record<string, [string, string, number, number]> = { attack: ["K", "Kill", 4, 2], over: ["K", "Kill", 4, 2], serve: ["SA", "Ace", 2, 3], block: ["BS", "Stuff block", 4, 2], dig: ["D", "Dig", 4, 2] };
  return (m.touches || []).filter((x) => x.p === id && x.h === "us" && pick[x.s] && (x.w || x.s === "dig"))
    .filter((x) => !have.some((c) => c.matchId === m.id && x.t >= c.start - 1 && x.t <= c.end + 1))
    .map((x) => { const [code, name, a, b] = pick[x.s]; return { id: `${m.id}:ft${Math.round(x.t * 100)}`, matchId: m.id, url: m.video!, start: Math.max(0, Math.round((x.t - a) * 10) / 10), end: Math.round((x.t + b) * 10) / 10, label: name, t: code, p: id, date: m.date, opp: m.opp, set: x.n }; });
}
