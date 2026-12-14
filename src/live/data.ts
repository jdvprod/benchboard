/** Data for FloorCall Live: the public season hub and single-game links, polled while a match is live. */
import { useEffect, useRef, useState } from "react";
import { cloudAvailable, rpc, TOO_MANY, tooMany } from "../cloud/client";
import { mergeLogs, replay, Replay } from "../sports/volleyball/engine";
import { locale, tr } from "../lib/i18n";

export interface LPlayer { id: string; num: string; first: string; last: string; pos: string; photo?: string | null }
export interface LMatch { id: string; opp: string; date: string; bestOf?: number; setTo?: number; cap?: number | null; status: string; event?: string; site?: string; kind?: string; scrim?: any; imported?: { season?: boolean } | null; tournamentId?: string | null; oppLogo?: string | null; oppRoster?: Record<string, { name?: string; pos?: string }> | null }
export interface LSched { id: string; date: string; time: string; opp: string; site: string; event: string }
export interface SeasonData { team: { name: string; level: string; color?: string; logo?: string | null; schedule: LSched[]; tournaments?: import("../tournament/model").Tournament[]; waitRule?: number | null } | null; season: string | null; matches: LMatch[]; logs: { matchId: string; events: any[] }[]; players: LPlayer[]; live?: { matchId: string; code: string }[]; practices?: { id: string; date: string; start: string; title: string; plan?: { title: string; minutes: number }[] | null }[];
  /** v46: what the server found changed at AES or SportWrench, per tournament, newest first */
  scheduleChanges?: { tournamentId: string; changes: { at: number; text: string }[]; checked?: string }[]; at: string }
export interface WatchData { team: { name: string; color: string; level: string; logo?: string | null } | null; match: LMatch; logs: any[][]; players: LPlayer[]; at: string }
export interface Game { m: LMatch; R: Replay }

/** Imported season totals count toward stats but aren't a match result. */
export const isResult = (g: Game) => !g.m.imported?.season;
export const isLive = (g: Game) => g.m.status === "live" && !g.R.matchOver;
export const replayOf = (m: LMatch, logs: any[][]): Replay => replay(mergeLogs(logs), { id: m.id, bestOf: m.bestOf || 5, scrim: m.scrim, setTo: m.setTo, cap: m.cap });

/** Polls an RPC: every `fast` ms while `live(data)` is true and the page is visible, every `slow` ms otherwise. */
function usePoll<T>(fnName: string, code: string, isActive: (r: T) => boolean, fast: number, slow: number, missing: string, always = false) {
  const [d, setD] = useState<T | null>(null), [err, setErr] = useState(""), [got, setGot] = useState(0), live = useRef(false);
  useEffect(() => {
    let stop = false, timer: any;
    const load = async () => {
      try {
        const r: T | null = await rpc(fnName, { share: code }, true); if (stop) return;
        if (!r || !isActive(r)) setErr(tr(missing)); else { live.current = (r as any).__live ?? false; setD(r); setGot(Date.now()); setErr(""); }
      } catch (x) { if (!stop) setErr((e) => (tooMany(x) ? tr(TOO_MANY) : e || tr("Reconnecting…"))); }
      if (!stop) timer = setTimeout(load, (always || document.visibilityState === "visible") && live.current ? fast : slow);
    };
    if (!code) { setD(null); return () => {}; }
    if (cloudAvailable()) load(); else setErr(tr("Live links aren't set up for this site yet."));
    const wake = () => { if (document.visibilityState === "visible") { clearTimeout(timer); load(); } };
    document.addEventListener("visibilitychange", wake);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); };
  }, [code]);
  return { d, err, got };
}

export function useSeason(code: string, fast = 8000, slow = 60000, always = false) {
  return usePoll<SeasonData>("season_view", code, (r) => { (r as any).__live = r.matches.some((m) => m.status === "live"); return !!r.team; }, fast, slow, "We couldn't find that team. Check the link or code with the coach.", always);
}
export function useWatch(code: string, fast = 5000, always = false) {
  return usePoll<WatchData>("watch", code, (r) => { (r as any).__live = r.match?.status === "live"; return !!r.match; }, fast, 20000, "This game link isn't active. Ask the coach for a new one.", always);
}

/** Games in a season, newest first; a live match shows even before its first point. */
export function seasonGames(d: SeasonData): Game[] {
  return d.matches.map((m) => ({ m, R: replayOf(m, d.logs.filter((l) => l.matchId === m.id).map((l) => l.events || [])) }))
    .filter((g) => g.m.status === "live" || g.R.sets.some((s) => s.us + s.them > 0) || g.R.log.some((l) => l.kind === "stat"))
    .sort((a, b) => b.m.date.localeCompare(a.m.date));
}

export const fmtDay = (d: string) => { const x = new Date(d + "T12:00:00"); return isNaN(+x) ? d : x.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric" }); };
export const fmtTime = (t: string) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
/** "#7 Maya C." (or "#7" for a player kept off public pages) */
export const pname = (p?: LPlayer | null, full = true) => !p ? "" : p.first ? `#${p.num} ${p.first}${full && p.last ? " " + p.last + "." : ""}` : `#${p.num}`;
