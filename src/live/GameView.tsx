/** One game on FloorCall Live: scoreboard, then Gamecast · Box score · Play-by-play · Team stats. */
import { StreamBox } from "./Stream";
import { Avatar, TeamLogo } from "../ui/Logo";
import { useState } from "react";
import { aggregate, LogEntry, momentum, serverOf, Stat } from "../sports/volleyball/engine";
import { teamPointsWon, teamBlocks, blocks, fmtAvg, fmtHit, fmtPct, hitting, passAvg, ratio, serveErrors, serves, teamMetrics } from "../sports/volleyball/metrics";
import { Momentum, FlowPoint } from "../ui/Momentum";
import { WinChance } from "../ui/WinChance";
import { GameScore } from "../ui/GameScore";
import { fmtDay, Game, isLive, LPlayer, pname } from "./data";
import { oppPlay, playName, tr } from "../lib/i18n";
import { GameCourt } from "./Court";
import { GameLeaders, TheirBox } from "./Leaders";

type Tab = "cast" | "box" | "pbp" | "leaders" | "team";
const TABS: [Tab, string][] = [["cast", "Gamecast"], ["box", "Box score"], ["pbp", "Play-by-play"], ["leaders", "Leaders"], ["team", "Team stats"]];

export function GameView({ g, team, players, fresh, back, logo, code }: { g: Game; team: string; players: LPlayer[]; fresh?: string; back?: { href: string; label: string }; logo?: string | null; /** the Live code (game or team) for parent livestreams */ code?: string }) {
  const { m, R } = g, c = R.cur, live = isLive(g), them = m.opp || "Opponent";
  const P = new Map(players.map((p) => [p.id, p]));
  const [tab, setTab] = useState<Tab>("cast");
  const fkey = "bbl-follow-" + m.id;
  const [follow, setF] = useState<string>(() => { try { return localStorage.getItem(fkey) || ""; } catch { return ""; } });
  const setFollow = (id: string) => { setF(id); try { if (id) localStorage.setItem(fkey, id); else localStorage.removeItem(fkey); } catch { /* private mode */ } };
  const srv = c ? serverOf(c) : null;
  return <div className="lv-game">
    {back && <a className="lv-back" href={back.href}>‹ {back.label}</a>}
    <GameScore R={R} us={team} them={them} live={m.status === "live"} server={c && c.serve === "us" && srv ? pname(P.get(srv), false) || undefined : undefined} meta={live ? fresh : undefined} logos={{ us: logo, them: m.oppLogo }} />
    {code && <StreamBox code={code} matchId={m.id} live={m.status === "live"} R={R} us={team} them={them} nameOf={(id) => pname(P.get(id), false) || ""} />}
    <p className="lv-when">{fmtDay(m.date)}{m.site === "away" ? tr(" · Away") : m.site === "home" ? tr(" · Home") : ""}{m.event ? " · " + m.event : ""}</p>
    <nav className="lv-tabs" aria-label={tr("Game sections")}>{TABS.map(([k, l]) => <button key={k} aria-current={tab === k ? "page" : undefined} onClick={() => setTab(k)}>{tr(l)}</button>)}</nav>
    {tab === "cast" && <Gamecast g={g} team={team} P={P} follow={follow} setFollow={setFollow} players={players} logos={{ us: logo, them: m.oppLogo }} openPbp={() => setTab("pbp")} />}
    {tab === "box" && <><BoxScore g={g} team={team} P={P} follow={follow} logo={logo} /><TheirBox A={aggregate(g.R.sets)} them={m.opp || "Opponent"} logo={m.oppLogo} ro={m.oppRoster} /><TeamStats g={g} team={team} /></>}
    {tab === "leaders" && <GameLeaders A={aggregate(g.R.sets)} P={P} team={team} them={m.opp || "Opponent"} logos={{ us: logo, them: m.oppLogo }} ro={m.oppRoster} />}
    {tab === "pbp" && <PlayByPlay g={g} team={team} P={P} follow={follow} logos={{ us: logo, them: m.oppLogo }} />}
    {tab === "team" && <TeamStats g={g} team={team} />}
  </div>;
}

/** Plain-language line for one play. */
export type Roster = Record<string, { name?: string; pos?: string }> | null | undefined;
const THEIRS = /^(OK|OA|OE|TP)$/;
/** Who made their play: the team, plus the jersey number and the name if the coach entered them. */
export function theirWho(l: { op?: string }, them: string, ro: Roster): string {
  if (!l.op) return them; const nm = ro?.[l.op]?.name; return `${them} #${l.op}${nm ? " " + nm : ""}`;
}
/** How their play went: a point and how they got it. */
export function theirWhat(t: string): string {
  return ({ OK: tr("Point · kill"), OA: tr("Point · ace"), TP: tr("Point"), OE: tr("Error") } as Record<string, string>)[t] || playName(t);
}
export function playText(l: LogEntry, team: string, them: string, P: Map<string, LPlayer>, ro?: Roster): string {
  const nm = (id?: string | null) => pname(id ? P.get(id) : null, false);
  if (l.kind === "set") return tr("Set {n} · {team} serves first", { n: l.set, team: l.serve === "us" ? team : them });
  if (l.kind === "to") return tr("Timeout {team}", { team: l.v === "us" ? team : them });
  if (l.kind === "sub") return tr("Sub: {a} in for {b}", { a: nm(l.in) || tr("player"), b: nm(l.out) || tr("player") });
  if (l.kind !== "stat") return "";
  if (THEIRS.test(l.t)) return theirWho(l, them, ro) + " · " + theirWhat(l.t);
  let s = (l.p && nm(l.p) ? nm(l.p) + " · " : "") + playName(l.t);
  if (l.op) s += " · " + theirWho(l, them, ro);
  return s;
}

type Logos = { us?: string | null; them?: string | null };
function Gamecast({ g, team, P, follow, setFollow, players, logos, openPbp }: { g: Game; team: string; P: Map<string, LPlayer>; follow: string; setFollow: (id: string) => void; players: LPlayer[]; logos: Logos; openPbp: () => void }) {
  const { m, R } = g, c = R.cur, A = aggregate(R.sets), them = m.opp || "Opponent";
  const fp = follow ? P.get(follow) : undefined, fs: Stat | undefined = fp ? A.ps[follow] : undefined;
  return <div className="lv-cast">
    <div className="lv-cast-court">{(c || R.log.length > 0) && <GameCourt c={c} P={P} log={R.log} team={team} them={them} follow={follow} logos={logos} live={isLive(g)} ro={m.oppRoster} />}</div>
    <div className="lv-cast-pbp"><PlayByPlay g={g} team={team} P={P} follow={follow} logos={logos} feed openFull={openPbp} /></div>
    <div className="lv-cast-rest">
    <BoxScore g={g} team={team} P={P} follow={follow} logo={logos.us} />
    <TheirBox A={A} them={them} logo={logos.them} ro={m.oppRoster} />
    {!m.scrim && R.sets.reduce((n, x) => n + x.rallies.length, 0) >= 2 && <section className="lv-card"><div className="lv-h"><h2>{tr("Win chance")}</h2></div>
      <WinChance R={R} bestOf={m.bestOf || 5} setTo={m.setTo} cap={m.cap} us={team} them={them} live={isLive(g)} describe={(n, i) => { const r = R.sets.find((x) => x.n === n)?.rallies[i]; if (!r) return ""; const who = r.p ? pname(P.get(r.p), false) : ""; return [who, r.w === "them" ? oppPlay(r.end, them) || playName(r.end) : playName(r.end)].filter(Boolean).join(" · "); }} /></section>}
    {R.sets.some((x) => x.rallies.length > 1) && <SetFlow sets={R.sets} cur={c?.n ?? null} live={isLive(g)} team={team} them={them} P={P} />}
    <section className="lv-card">
      <div className="lv-h"><h2>{tr("Follow a player")}</h2>
        <select className="input" value={follow} onChange={(e) => setFollow(e.target.value)} aria-label={tr("Follow a player")}><option value="">{tr("Choose…")}</option>{players.slice().sort((a, b) => (+a.num || 0) - (+b.num || 0)).map((p) => <option key={p.id} value={p.id}>{pname(p)}</option>)}</select></div>
      {fp ? <div className="lv-follow">
        <div className="lv-follow-nm">{fp.photo ? <Avatar photo={fp.photo} num={fp.num} size={42} /> : <span className="lv-jersey">{fp.num}</span>}<div><b>{fp.first || tr("Player #{n}", { n: fp.num })}</b><small>{fp.pos}{c && (c.lu?.includes(follow) || c.lib === follow) && isLive(g) ? tr(" · on the court now") : ""}</small></div></div>
        <div className="lv-follow-k">{([["Kills", fs?.K || 0], ["Aces", fs?.SA || 0], ["Digs", fs?.D || 0], ["Blocks", fs ? +blocks(fs).toFixed(1) : 0], ["Assists", fs?.AST || 0]] as [string, number][]).map(([l, v]) => <div key={l}><b>{v}</b><span>{tr(l)}</span></div>)}</div>
        {fs && fs.TA > 0 && <p className="lv-note">{tr("Hitting {h} on {n} swings", { h: fmtHit(hitting(fs)), n: fs.TA })}{fs.R ? tr(" · passing {p} on {n}", { p: fmtAvg(passAvg(fs)), n: fs.R }) : ""}</p>}
      </div> : <p className="lv-note">{tr("Pick a player to see their numbers update with every point.")}</p>}
    </section>
    <GameLeaders A={A} P={P} team={team} them={them} logos={logos} ro={m.oppRoster} compact />
    </div>
  </div>;
}

/** Who a play belongs to: their kills, aces, errors and points are theirs; everything else is ours. */
const sideOf = (l: LogEntry): "us" | "them" => (l.kind === "stat" && /^(OK|OA|OE|TP)$/.test(l.t) ? "them" : l.kind === "to" ? l.v : "us");

/** Play-by-play rows, broadcast style: team logo, the player's photo or number, their name, the play, and both scores. */
function PbpTable({ rows, team, them, P, follow, logos, endOf, ro }: { rows: LogEntry[]; team: string; them: string; P: Map<string, LPlayer>; follow: string; logos: Logos; endOf?: { us: number; them: number; won: boolean | null }; ro?: Roster }) {
  return <table className="lv-espn">
    <thead><tr><th className="play">{tr("Play")}</th><th className="sc"><TeamLogo src={logos.us} name={team} size={20} /><span>{abbr(team)}</span></th><th className="sc"><TeamLogo src={logos.them} name={them} size={20} /><span>{abbr(them)}</span></th></tr></thead>
    <tbody>
      {endOf && <tr className="lv-espn-end"><td colSpan={3}>{endOf.won == null ? tr("In progress") : tr("End of set")}<b>{team} {endOf.us}, {them} {endOf.them}</b></td></tr>}
      {rows.map((l) => {
        if (l.kind === "to" || l.kind === "sub") return <tr key={l.id} className="lv-espn-note"><td colSpan={3}>{playText(l, team, them, P, ro)}</td></tr>;
        if (l.kind !== "stat") return null;
        const side = sideOf(l), p = l.p ? P.get(l.p) : undefined, pt = !!l.w, theirs = THEIRS.test(l.t);
        const where = l.z && l.z !== "out" ? tr(" · area {z}", { z: String(l.z) }) : "";
        return <tr key={l.id} className={"lv-espn-row " + side + (pt ? " pt pt-" + l.w : " minor") + (follow && l.p === follow ? " mine" : "")}>
          <td className="play"><div className="lv-espn-play">
            <TeamLogo src={side === "them" ? logos.them : logos.us} name={side === "them" ? them : team} size={22} className="lv-espn-logo" />
            {p ? <Avatar photo={p.photo} num={p.num} size={34} className="lv-espn-pic" /> : theirs && l.op ? <span className="lv-espn-num">{l.op}</span> : null}
            <span className="lv-espn-txt">
              {theirs ? <><b>{theirWho(l, them, ro)}</b><span>{theirWhat(l.t)}{where}</span></>
                : <>{p && <b>{pname(p)}</b>}<span>{playName(l.t)}{l.op ? " · " + theirWho(l, them, ro) : ""}{where}</span></>}
            </span>
          </div></td>
          <td className={"sc" + (l.w === "us" ? " on" : "")}>{pt ? l.us : ""}</td><td className={"sc" + (l.w === "them" ? " on" : "")}>{pt ? l.them : ""}</td>
        </tr>; })}
    </tbody>
  </table>;
}
const abbr = (n: string) => { const w = n.replace(/\s+(high school|hs|volleyball club|volleyball|vbc|club|academy)$/i, "").trim().split(/\s+/); return (w.length > 1 ? w.map((x) => x[0]).join("").slice(0, 4) : w[0].slice(0, 4)).toUpperCase(); };

/** Box score, broadcast style: starters and bench, every player's line, did-not-play rows, team totals. */
function BoxScore({ g, team, P, follow, logo }: { g: Game; team: string; P: Map<string, LPlayer>; follow: string; logo?: string | null }) {
  const A = aggregate(g.R.sets), them = g.m.opp || "Opponent", first = g.R.sets[0];
  const start = new Set([...(first?.startLu || []), ...(first?.lib ? [first.lib] : [])]);
  const byNum = (a: string, b: string) => (+P.get(a)!.num || 0) - (+P.get(b)!.num || 0);
  const played = (id: string) => !!(A.setsPlayed[id] || A.ps[id]);
  const starters = [...P.keys()].filter((id) => start.has(id)).sort(byNum), bench = [...P.keys()].filter((id) => !start.has(id)).sort((a, b) => (+played(b) - +played(a)) || byNum(a, b));
  const pts = (s: Stat) => s.K + s.SA + s.BS + s.BA; // each blocker on a shared block gets the point
  const COLS: [string, string, (s: Stat, served: number) => string | number][] = [
    ["K", "Kills", (s) => s.K], ["E", "Attack errors", (s) => s.AE], ["TA", "Attack attempts", (s) => s.TA], ["PCT", "Hitting percentage", (s) => (s.TA ? fmtHit(hitting(s)) : "–")],
    ["AST", "Assists", (s) => s.AST], ["SA", "Service aces", (s) => s.SA], ["SE", "Service errors", (s) => serveErrors(s)],
    ["REC", "Serve receptions", (s) => s.R], ["RE", "Reception errors", (s) => s.P0], ["PASS", "Pass average, 0–3", (s) => (s.R ? fmtAvg(passAvg(s)) : "–")],
    ["DIG", "Digs", (s) => s.D], ["BS", "Solo blocks", (s) => s.BS], ["BA", "Block assists", (s) => s.BA], ["BT", "Block touches", (s) => s.BT || 0],
    ["BLK", "Total blocks: solo plus assists", (s) => blocks(s)], ["PTS", "Points: kills + aces + blocks", (s) => pts(s)],
  ];
  const head = (label: string) => <tr className="lv-ebox-sec"><th className="nm" scope="col">{label}</th><th scope="col" title={tr("Sets played")}>SP</th>{COLS.map(([k, t]) => <th key={k} scope="col" title={tr(t)}>{k}</th>)}</tr>;
  const line = (id: string) => {
    const p = P.get(id)!, s = A.ps[id];
    return <tr key={id} className={id === follow ? "mine" : undefined}>
      <th className="nm" scope="row"><span className="lv-ebox-nm"><b>{p.first ? p.first + (p.last ? " " + p.last + "." : "") : tr("Player #{n}", { n: p.num })}</b><small>{p.num ? "#" + p.num : ""}{p.pos ? " " + p.pos : ""}</small></span></th>
      {played(id) ? <><td>{A.setsPlayed[id] || 0}</td>{COLS.map(([k, , f]) => <td key={k}>{s ? f(s, A.srv[id]?.n || 0) : 0}</td>)}</> : <td className="dnp" colSpan={COLS.length + 1}>{tr("Did not play")}</td>}
    </tr>;
  };
  return <section className="lv-card lv-ebox">
    <header className="lv-ebox-h"><TeamLogo src={logo} name={team} size={30} /><h2>{team}</h2></header>
    <div className="lv-ebox-scroll"><table>
      {starters.length > 0 && <><thead>{head(tr("Starters"))}</thead><tbody>{starters.map(line)}</tbody></>}
      <thead>{head(starters.length ? tr("Bench") : tr("Players"))}</thead><tbody>{bench.map(line)}</tbody>
      <tfoot>
        <tr className="tot"><th className="nm" scope="row">{tr("Team")}</th><td>{A.sets}</td>{COLS.map(([k, , f]) => <td key={k}>{k === "BLK" ? teamBlocks(A) : k === "PTS" ? teamPointsWon(A) : f(A.T, A.psc.n)}</td>)}</tr>
      </tfoot>
    </table></div>
    <p className="lv-note">{tr("{them}: {k} kills, {a} aces, {e} errors. SP = sets played. PCT = (kills − errors) ÷ attempts.", { them, k: A.team.OK, a: A.team.OA, e: A.team.OE })}</p>
  </section>;
}

function PlayByPlay({ g, team, P, follow, logos, feed, openFull }: { g: Game; team: string; P: Map<string, LPlayer>; follow: string; logos: Logos; feed?: boolean; openFull?: () => void }) {
  const { m, R } = g, them = m.opp || "Opponent";
  const [all, setAll] = useState(false), [mine, setMine] = useState(false);
  const fp = follow ? P.get(follow) : undefined;
  const keep = (l: LogEntry) => {
    if (mine && fp) return (l.kind === "stat" && l.p === follow) || (l.kind === "sub" && (l.in === follow || l.out === follow));
    return l.kind === "to" || l.kind === "sub" || (l.kind === "stat" && (all || !!l.w));
  };
  const sets: { n: number; items: LogEntry[] }[] = [];
  for (const l of R.log) { if (l.kind === "set") sets.push({ n: l.set, items: [] }); else if (sets.length && keep(l)) sets[sets.length - 1].items.push(l); }
  const [pick, setPick] = useState<number>(0), shown = sets.find((s) => s.n === pick) || sets[sets.length - 1];
  const st = shown ? R.sets.find((x) => x.n === shown.n) : undefined;
  return <section className={"lv-card lv-pbp-card" + (feed ? " feed" : "")}>
    <div className="lv-h"><h2>{tr("Play-by-play")}</h2><div className="lv-filters">
      <label><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> {tr("Every touch")}</label>
      {fp && <label><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> {tr("Only {name}", { name: pname(fp, false) })}</label>}</div></div>
    {sets.length > 1 && <nav className="lv-sets" aria-label={tr("Sets")}>{sets.map((s) => <button key={s.n} aria-current={shown?.n === s.n ? "true" : undefined} onClick={() => setPick(s.n)}>{tr("Set {n}", { n: s.n })}</button>)}</nav>}
    {shown && <div className="lv-pbp-scroll"><PbpTable rows={shown.items.slice().reverse()} team={team} them={them} P={P} follow={follow} logos={logos} ro={m.oppRoster} endOf={st ? { us: st.us, them: st.them, won: st.winner ? true : m.status === "live" ? null : true } : undefined} />
      <p className="lv-espn-start">{tr("Start of set {n}", { n: shown.n })}</p></div>}
    {feed && openFull && <button className="lv-more lv-pbp-all" onClick={openFull}>{tr("Full play-by-play")}</button>}
  </section>;
}

function TeamStats({ g, team }: { g: Game; team: string }) {
  const A = aggregate(g.R.sets), M = teamMetrics(A), them = g.m.opp || "Opponent";
  const rows: [string, number | null, number | null, (v: number | null) => string, boolean][] = [
    [tr("Points"), A.us, A.them, (v) => String(v ?? "—"), true],
    [tr("Kills"), A.T.K, A.team.OK, (v) => String(v ?? "—"), true],
    [tr("Aces"), A.T.SA, A.team.OA, (v) => String(v ?? "—"), true],
    [tr("Blocks"), teamBlocks(A), null, (v) => (v == null ? "—" : String(v)), true],
    [tr("Errors (points given)"), M.freePoints.ours, M.freePoints.theirs, (v) => String(v ?? "—"), false],
    [tr("Side-out %"), M.sideOut, ratio(A.psc.n - A.psc.w, A.psc.n), fmtPct, true],
    [tr("Serve in %"), M.serveIn, null, fmtPct, true],
    [tr("Hitting %"), M.hitting, null, fmtHit, true],
    [tr("Pass average"), M.passAvg, null, fmtAvg, true],
  ];
  return <section className="lv-card"><div className="lv-h"><h2>{tr("Team stats")}</h2></div>
    <div className="lv-cmp"><div className="lv-cmp-h"><b className="us">{team}</b><b className="them">{them}</b></div>
      {rows.map(([label, a, b, f, higher]) => { const both = a != null && b != null && a + b > 0, ua = both ? (a as number) / ((a as number) + (b as number)) : null;
        const better = both && a !== b ? ((a as number) > (b as number)) === higher : null;
        return <div key={label} className="lv-cmp-r"><span className={"v" + (better === true ? " lead" : "")}>{f(a)}</span><span className="k">{label}</span><span className={"v" + (better === false ? " lead" : "")}>{f(b)}</span>
          {ua != null && <i className="bar" aria-hidden="true"><i style={{ width: `${Math.round(ua * 100)}%` }} /></i>}</div>; })}
    </div>
    <p className="lv-note">{tr("Opponent numbers come from what {team}'s staff recorded; some only exist for {team}.", { team })}</p>
  </section>;
}

/** The flow of each set: who led, by how much, the runs and the timeouts. Opens on the set being played. */
function SetFlow({ sets, cur, live, team, them, P }: { sets: import("../sports/volleyball/engine").SetState[]; cur: number | null; live: boolean; team: string; them: string; P: Map<string, LPlayer> }) {
  const played = sets.filter((x) => x.rallies.length > 0);
  const [pick, setPick] = useState<number | null>(null);
  const n = pick ?? cur ?? played[played.length - 1]?.n ?? 1, s = played.find((x) => x.n === n) || played[played.length - 1];
  if (!s) return null;
  const describe = (pt: FlowPoint) => {
    const who = pt.p ? pname(P.get(pt.p), false) : "";
    const what = pt.w === "them" ? oppPlay(pt.end, them) || playName(pt.end) : playName(pt.end);
    return [who, what].filter(Boolean).join(" · ") || (pt.w === "us" ? team : them);
  };
  return <section className="lv-card">
    <div className="lv-h"><h2>{tr("Momentum · set {n}", { n: s.n })}</h2>
      {played.length > 1 && <div className="lv-setpick" role="group" aria-label={tr("Set")}>{played.map((x) => <button key={x.n} aria-pressed={x.n === s.n} onClick={() => setPick(x.n)}>{x.n}</button>)}</div>}</div>
    <Momentum rallies={s.rallies} us={team} them={them} height={150} live={live && s.n === cur} describe={describe} />
  </section>;
}
