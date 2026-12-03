/** The Archive: retired teams and finished seasons. Out of the team list and the season pickers, kept with every
 * stat; open one to look back, or bring it back into play. */
import { all, archivedTeams, archiveSeason, archiveTeam, get, replayOf, setPrefs, state, team } from "../../data/store";
import type { Season, Team } from "../../data/model";
import { recordOf, type Replay } from "../../sports/volleyball/engine";
import { setUi } from "../../app/ui";
import { go } from "../../app/router";
import { Card } from "../../ui/kit";
import { TeamMark } from "../../app/TeamMenu";
import { isViewer } from "../../app/viewAs";

const games = (teamId: string, seasonId?: string) => all("matches").filter((m) => m.teamId === teamId && m.kind === "match" && (!seasonId || m.seasonId === seasonId));
const record = (teamId: string, seasonId?: string) => { const ms = games(teamId, seasonId), rs = ms.map((m) => replayOf(m)).filter((r): r is Replay => !!r); return { n: ms.length, rec: rs.length ? recordOf(rs).text : null, last: ms.map((m) => m.date).sort().pop() || null }; };
const when = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export function ArchivePage() {
  const teams = archivedTeams(), here = team();
  // finished seasons of every team on this device, grouped by team, the open team first
  const seasons = all("seasons").filter((s) => s.archived && get("teams", s.teamId)).sort((a, b) => (a.teamId === state.prefs.teamId ? -1 : 0) - (b.teamId === state.prefs.teamId ? -1 : 0) || b.createdAt - a.createdAt);
  const byTeam = new Map<string, Season[]>(); for (const s of seasons) byTeam.set(s.teamId, [...(byTeam.get(s.teamId) || []), s]);
  const open = (t: Team) => { setPrefs({ teamId: t.id }); go("home"); };
  const viewSeason = (s: Season) => { if (state.prefs.teamId !== s.teamId) setPrefs({ teamId: s.teamId }); setUi({ statsSeason: s.id, statsScope: "season" }); go("stats"); };
  return <div className="page archive">
    <div className="page-hd"><h1>Archive</h1></div>
    <p className="muted arc-lead">Teams you've retired and seasons you've finished. Every match and stat is kept; they're just out of the way.</p>
    {!teams.length && !seasons.length && <p className="empty">Nothing here yet. Finish a season on the Team page, or archive last year's team, and it lands here.</p>}
    {teams.length > 0 && <Card title="Teams">
      <ul className="arc-list">{teams.map((t) => { const r = record(t.id), ns = all("seasons").filter((s) => s.teamId === t.id).length;
        return <li key={t.id}><TeamMark t={t} size={32} />
          <div className="arc-main"><b>{t.name}</b><span className="small muted">{[t.level, ns > 1 ? `${ns} seasons` : null, r.n ? `${r.n} ${r.n === 1 ? "match" : "matches"}${r.rec ? `, ${r.rec}` : ""}` : "No matches", `archived ${when(t.archived!)}`].filter(Boolean).join(" · ")}</span></div>
          <div className="arc-acts"><button className="btn sm" onClick={() => open(t)}>{here?.id === t.id ? "Open" : "Look back"}</button>{!isViewer(t.id) && <button className="btn sm ghost" onClick={() => archiveTeam(t.id, false)}>Bring back</button>}</div></li>; })}</ul>
    </Card>}
    {[...byTeam].map(([tid, ss]) => { const t = get("teams", tid)!; return <Card key={tid} title={`Finished seasons${byTeam.size > 1 || tid !== state.prefs.teamId ? `: ${t.name}` : ""}`}>
      <ul className="arc-list">{ss.map((s) => { const r = record(tid, s.id);
        return <li key={s.id}><div className="arc-main"><b>{s.name}</b><span className="small muted">{[r.n ? `${r.n} ${r.n === 1 ? "match" : "matches"}${r.rec ? `, ${r.rec}` : ""}` : "No matches", `finished ${when(s.archived!)}`].join(" · ")}</span></div>
          <div className="arc-acts"><button className="btn sm" onClick={() => viewSeason(s)}>See its stats</button>{!isViewer(tid) && <button className="btn sm ghost" onClick={() => archiveSeason(s.id, false)}>Bring back</button>}</div></li>; })}</ul>
    </Card>; })}
  </div>;
}
