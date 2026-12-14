/** Link a tournament to its event on AES: paste the link from the AES site, pick the division and team, and the whole
 *  schedule comes in (pool, work duties, bracket). It refreshes on game days, and families following the team get
 *  phone alerts when a court or time changes. */
import { useEffect, useMemo, useRef, useState } from "react";
import { cloudAvailable, currentUser, fn } from "../../cloud/client";
import { isLinked, roleOn } from "../../cloud/sync";
import { siteUrl } from "../../cloud/links";
import { isViewer } from "../../app/viewAs";
import { go } from "../../app/router";
import { team, todayISO, toast, uid } from "../../data/store";
import { Tournament } from "../../tournament/model";
import { due, keepSnap, lastSnap, mergeAes, siteName, Snap, sourceOf } from "../../tournament/aes";
import { guessUs } from "../../tournament/paste";

interface Ev { src: "aes" | "sw"; key: string; division?: string; team?: string; name: string; site?: string; start?: string; end?: string; divisions: { id: string; name: string }[] }
const errOf = (e: any) => e?.status === 404 ? "Schedule import isn't switched on for FloorCall yet. Paste the schedule instead for now."
  : e?.message || "The schedule site didn't answer. Try again in a minute, or paste the schedule instead.";
export const aesReady = () => cloudAvailable() && !!currentUser();
const canCoach = () => { const t = team(); return !!t && !t.sample && isLinked(t.id) && !isViewer(t.id) && ["owner", "coach"].includes(roleOn(t.id) || ""); };

/** Turn on phone alerts for families (server checks every few minutes on the tournament's days). Quietly skipped if the team isn't synced. */
async function watch(t: Tournament): Promise<boolean> {
  const tm = team(); if (!tm || !t.aes || !canCoach()) return false;
  const r = await fn("tourney", { action: "watch", src: t.aes.src || "aes", team_id: tm.id, tournament_id: t.id, key: t.aes.key, division: t.aes.division, team: t.aes.team, start: t.start, until: t.end || t.start, base: siteUrl("live") }).catch(() => null);
  return !!r?.ok;
}

export function AesImport({ t, save, clock, done }: { t?: Tournament; save: (t: Tournament) => void; clock: (x?: string) => string; done: () => void }) {
  const [link, setLink] = useState(""), [ev, setEv] = useState<Ev | null>(null), [div, setDiv] = useState(""), [teams, setTeams] = useState<{ id: string; name: string; club?: string }[] | null>(null);
  const [pick, setPick] = useState(""), [find, setFind] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const want = useRef("");
  const [q, setQ] = useState(""), [found, setFound] = useState<{ id: string; name: string; club?: string; division: string; divisionName: string }[] | null>(null), [finding, setFinding] = useState(false);
  const findIt = async () => { if (!ev || !q.trim()) return; setFinding(true); setErr(""); try { const r = await fn("tourney", { action: "find", src: ev.src, key: ev.key, q: q.trim() }); setFound(r?.teams || []); } catch (e) { setErr(errOf(e)); } setFinding(false); };
  const parsed = sourceOf(link);
  useEffect(() => {
    if (!ev || !div) return; setTeams(null); setErr("");
    fn("tourney", { action: "teams", src: ev.src, key: ev.key, division: div }).then((r) => {
      const list = r?.teams || []; setTeams(list);
      if (want.current && list.some((x: any) => x.id === want.current)) setPick(want.current);
      else if (ev.team && ev.division === div && list.some((x: any) => x.id === ev.team)) setPick(ev.team);
      else { const g = guessUs(list.map((x: any) => x.name), team()?.name || ""); setPick(list.find((x: any) => x.name === g)?.id || ""); }
    }).catch((e) => setErr(errOf(e)));
  }, [ev?.key, div]);
  const shown = useMemo(() => (teams || []).filter((x) => !find.trim() || (x.name + " " + (x.club || "")).toLowerCase().includes(find.trim().toLowerCase())), [teams, find]);

  if (!aesReady()) return <div className="stack tn-paste"><p className="small" style={{ margin: 0 }}>Bringing in a schedule from AES or SportWrench needs a free FloorCall account, so the schedule can be read for you.</p>
    <div className="row"><button className="btn primary" onClick={() => go("account")}>Sign in</button><button className="btn" onClick={done}>Cancel</button></div></div>;

  const look = async () => {
    setBusy(true); setErr(""); setEv(null); setTeams(null);
    try { const r: Ev = await fn("tourney", { action: "event", link }); setEv(r); setDiv(r.division && r.divisions.some((d) => d.id === r.division) ? r.division : r.divisions.length === 1 ? r.divisions[0].id : ""); }
    catch (e) { setErr(errOf(e)); }
    setBusy(false);
  };
  const bring = async () => {
    if (!ev || !div || !pick) return;
    setBusy(true); setErr("");
    try {
      const snap: Snap = await fn("tourney", { action: "schedule", src: ev.src, key: ev.key, division: div, team: pick });
      if (!snap?.matches?.length) { setErr(`${siteName(ev.src)} hasn't posted this team's schedule yet. Link it anyway and it fills in when it does.`); }
      const base: Tournament = t || { id: uid("tn"), name: ev.name || "Tournament", start: ev.start || todayISO(), end: ev.end && ev.end !== ev.start ? ev.end : undefined, site: ev.site, poolTeams: [], games: [], others: [], createdAt: Date.now() };
      const linked: Tournament = { ...base, aes: { src: ev.src, key: ev.key, division: div, team: pick, teamName: teams?.find((x) => x.id === pick)?.name } };
      const { t: merged } = mergeAes(linked, snap, { bestOf: 2, scoring: team()?.settings.scoring || "25" }, () => uid("tg"), Date.now(), clock, null);
      save(merged); keepSnap(merged.id, snap);
      const on = await watch(merged); if (on) save({ ...merged, aes: { ...merged.aes!, watching: true } });
      const n = merged.games.filter((g) => g.src).length;
      toast(`${n} ${n === 1 ? "game" : "games"} from ${siteName(ev.src)}.${on ? " Families following the team get alerts when the schedule changes." : ""}`);
      done(); if (!t) go("tournament", merged.id);
    } catch (e) { setErr(errOf(e)); }
    setBusy(false);
  };

  return <div className="stack tn-paste">
    <label className="field"><span className="label">Link from AES or SportWrench</span>
      <input className="input" value={link} onChange={(e) => { setLink(e.target.value); setEv(null); }} placeholder="Paste your team's page address" spellCheck={false} /></label>
    <p className="small muted" style={{ margin: 0 }}>Open the event on AES (results.advancedeventsystems.com) or SportWrench, now OTTO EVENT (events.sportwrench.com), find your team, and copy the address. A link to the event works too.</p>
    {!ev && <div className="row"><button className="btn primary" disabled={!parsed || busy} onClick={look}>{busy ? "Looking…" : "Find the event"}</button><button className="btn" onClick={done}>Cancel</button></div>}
    {link.trim() && !parsed && <p className="hint warn">That isn't an AES or SportWrench event link.</p>}
    {ev && <>
      <p style={{ margin: 0 }}><b>{ev.name}</b>{ev.site ? <span className="muted"> · {ev.site}</span> : null}</p>
      {!ev.team && <div className="stack" style={{ gap: 6 }}>
        <label className="field"><span className="label">Search by team or club</span>
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Team or club name" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); findIt(); } }} /></label>
        <div className="row"><button className="btn sm" disabled={!q.trim() || finding} onClick={findIt}>{finding ? "Looking…" : "Find"}</button>{found && !found.length && <span className="small muted">No team by that name. Pick the division instead.</span>}</div>
        {found && found.length > 0 && <ul className="tn-found">{found.map((x) => <li key={x.division + ":" + x.id}><button className="linkish" onClick={() => { want.current = x.id; setDiv(x.division); setPick(x.id); setFound(null); }}><b>{x.name}</b> <span className="muted small">{x.divisionName}{x.club ? " · " + x.club : ""}</span></button></li>)}</ul>}
        <p className="small muted" style={{ margin: 0 }}>Or pick the division and team:</p>
      </div>}
      <label className="field"><span className="label">Division</span>
        <select className="input" value={div} onChange={(e) => { setDiv(e.target.value); setPick(""); }}><option value="">Pick your division</option>{ev.divisions.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      {div && (teams ? <>
        {teams.length > 12 && <input className="input" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find your team or club" aria-label="Find your team" />}
        <label className="field"><span className="label">Your team</span>
          <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Pick your team</option>{shown.map((x) => <option key={x.id} value={x.id}>{x.name}{x.club ? ` (${x.club})` : ""}</option>)}</select></label>
      </> : !err && <p className="small muted">Loading teams…</p>)}
      <div className="row"><button className="btn primary" disabled={!pick || busy} onClick={bring}>{busy ? "Bringing it in…" : "Bring in the schedule"}</button><button className="btn" onClick={done}>Cancel</button></div>
    </>}
    {err && <p className="hint warn" role="alert">{err}</p>}
  </div>;
}

/** On a linked tournament: when it last read AES, a refresh, the latest changes; checks again every few minutes on game days. */
export function AesSync({ t, save, clock }: { t: Tournament; save: (t: Tournament) => void; clock: (x?: string) => string }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const latest = () => (team()?.tournaments || []).find((x) => x.id === t.id) || t;
  const refresh = async (quiet = false) => {
    const cur = latest(); if (!cur.aes || busy) return;
    setBusy(true); setErr("");
    try {
      const snap: Snap = await fn("tourney", { action: "schedule", src: cur.aes.src || "aes", key: cur.aes.key, division: cur.aes.division, team: cur.aes.team });
      const { t: merged, said } = mergeAes(latest(), snap, { bestOf: 2, scoring: team()?.settings.scoring || "25" }, () => uid("tg"), Date.now(), clock, lastSnap(cur.id));
      save(merged); keepSnap(cur.id, snap);
      if (said.length) toast(said[0] + (said.length > 1 ? ` (+${said.length - 1} more)` : ""));
      else if (!quiet) toast(`Up to date with ${siteName(cur.aes.src)}.`);
    } catch (e: any) { if (!quiet) setErr(errOf(e)); }
    setBusy(false);
  };
  useEffect(() => {
    if (!aesReady()) return;
    const tick = () => { if (document.visibilityState === "visible" && due(latest(), todayISO())) refresh(true); };
    tick(); const h = setInterval(tick, 60_000); return () => clearInterval(h);
  }, [t.id]);
  if (!t.aes) return null;
  const at = t.aes.at ? new Date(t.aes.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : "";
  return <section className="card tn-aes" aria-label={`${siteName(t.aes.src)} schedule`}>
    <div className="row between" style={{ gap: 8 }}>
      <span className="small"><b>Schedule from {siteName(t.aes.src)}</b>{t.aes.teamName ? ` · ${t.aes.teamName}` : ""}{at ? <span className="muted"> · checked {at}</span> : null}</span>
      <span className="row" style={{ gap: 6 }}>
        <button className="btn sm" disabled={busy || !aesReady()} onClick={() => refresh(false)}>{busy ? "Checking…" : "Check now"}</button>
        {!t.aes.watching && canCoach() && <button className="btn sm" onClick={async () => { const on = await watch(t); if (on) { save({ ...latest(), aes: { ...latest().aes!, watching: true } }); toast("Families following the team get alerts when the schedule changes."); } else toast("Sync this team first (Team → Cloud sync)."); }}>Alert families</button>}
        <button className="btn sm ghost" onClick={() => { const cur = latest(); save({ ...cur, aes: undefined, games: cur.games.map((g) => ({ ...g, src: undefined })), others: cur.others.map((o) => ({ ...o, src: undefined })) }); const tm = team(); if (tm && cur.aes?.watching) fn("tourney", { action: "unwatch", team_id: tm.id, tournament_id: cur.id }).catch(() => {}); toast(`Unlinked from ${siteName(cur.aes?.src)}. Your games stay.`); }}>Unlink</button>
      </span>
    </div>
    <p className="small muted" style={{ margin: "4px 0 0" }}>{t.aes.watching ? "Families following the team get a phone alert when a court, time or opponent changes." : `Checks ${siteName(t.aes.src)} every few minutes on game days while this page is open.`}</p>
    {err && <p className="hint warn" role="alert">{err}</p>}
    {t.log && t.log.length > 0 && <ul className="tn-log" aria-label="Schedule changes">{t.log.slice(0, 6).map((l, i) => <li key={i}><span className="muted small">{new Date(l.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span> {l.text}</li>)}</ul>}
  </section>;
}
