/** A scoreboard for a TV or a laptop at the gym: the team's live match in big type, following it set to set, then the
 *  next game when nothing is on. Open #/t/<code>/tv on any screen (cast a browser tab, or plug a laptop into a TV). */
import { useEffect } from "react";
import { fmtDay, fmtTime, LPlayer, seasonGames, useSeason } from "./data";
import { playText } from "./GameView";
import { TeamLogo } from "../ui/Logo";
import { useWakeLock } from "../ui/wakeLock";
import { tr } from "../lib/i18n";
import { isOn } from "../tournament/model";

export function Scoreboard({ code }: { code: string }) {
  const { d, err } = useSeason(code, 4000, 20000, true);
  const live = d ? seasonGames(d).find((g) => g.m.status === "live" && !g.R.matchOver) : undefined;
  useWakeLock(true);
  useEffect(() => { document.title = d?.team ? `${d.team.name} · ${tr("Scoreboard")}` : tr("Scoreboard"); document.body.classList.add("sb-body"); return () => document.body.classList.remove("sb-body"); }, [d?.team?.name]);
  if (!d?.team) return <div className="sb sb-wait"><p>{err || tr("Loading…")}</p></div>;
  const team = d.team.name;
  if (!live) {
    const today = new Date().toISOString().slice(0, 10);
    const next = d.team.schedule.filter((s) => s.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
    const tn = (d.team.tournaments || []).find((t) => isOn(t, today));
    return <div className="sb sb-wait">
      <TeamLogo src={d.team.logo} name={team} size={120} />
      <h1>{team}</h1>
      {tn ? <p>{tn.name}</p> : next ? <p>{tr("Next")}: {tr("vs {opp}", { opp: next.opp })} · {fmtDay(next.date)}{next.time ? " · " + fmtTime(next.time) : ""}</p> : <p>{tr("No match live right now. This screen updates on its own when one starts.")}</p>}
    </div>;
  }
  const { m, R } = live, cur = R.cur!, P = new Map<string, LPlayer>(d.players.map((p) => [p.id, p]));
  const last = [...R.log].reverse().find((l) => l.kind === "stat" && l.w) || [...R.log].reverse().find((l) => l.kind !== "stat");
  const side = (who: "us" | "them") => {
    const name = who === "us" ? team : m.opp, logo = who === "us" ? d.team!.logo : m.oppLogo;
    return <div className={"sb-side " + who} aria-label={`${name}: ${cur[who]}`}>
      <div className="sb-name"><TeamLogo src={logo || null} name={name} size={64} /><b>{name}</b>{cur.serve === who && <i className="sb-srv" aria-label={tr("Serving")} title={tr("Serving")} />}</div>
      <div className="sb-pts">{cur[who]}</div>
      <div className="sb-sets"><span>{tr("Sets")}</span> <b>{who === "us" ? R.wonUs : R.wonThem}</b></div>
    </div>;
  };
  return <div className="sb" role="region" aria-label={tr("Scoreboard")}>
    <div className="sb-top"><span>{m.event || ""}</span><span>{tr("Set {n}", { n: cur.n })}</span></div>
    <div className="sb-main">{side("us")}<div className="sb-vs" aria-hidden="true">–</div>{side("them")}</div>
    <div className="sb-hist">{R.sets.filter((s) => s.over).map((s) => <span key={s.n} className={s.winner === "us" ? "w" : "l"}>{tr("Set {n}", { n: s.n })} {s.us}–{s.them}</span>)}</div>
    {last && <div className="sb-last">{playText(last as any, team, m.opp, P, m.oppRoster as any)}</div>}
    <div className="sb-foot">FloorCall Live</div>
  </div>;
}
