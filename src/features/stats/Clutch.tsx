/** Clutch: win chance added. Each player's own plays, weighted by how much each moved the team's chance to win (a
 * kill at 23-23 of the deciding set counts for far more than one at 3-1), and the team's swing while she was on the
 * court, beside the plain +/- it weights. Plus the biggest plays of the selection. */
import { useMemo } from "react";
import type { Agg } from "../../sports/volleyball/engine";
import { winAdded } from "../../sports/volleyball/winprob";
import { playerMetrics } from "../../sports/volleyball/metrics";
import { player, playerName } from "../../data/store";
import { oppPlay, playName } from "../../lib/i18n";
import { go } from "../../app/router";
import { Card, fmtDate } from "../../ui/kit";
import type { Scope } from "./scope";

const pts = (v: number) => { const x = Math.round(v * 1000) / 10; return x === 0 ? "0.0" : `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}`; };

export function ClutchView({ S, A }: { S: Scope; A: Agg }) {
  const games = S.items.filter(({ m }) => m.kind === "match" && !m.scrim && (!m.imported || m.imported.source === "DataVolley"));
  const W = useMemo(() => winAdded(games.map(({ m, R }) => ({ R: S.single?.setN ? { ...R, sets: R.sets.filter((x) => x.n === S.single!.setN) } : R, bestOf: m.bestOf || 5, setTo: m.setTo, cap: m.cap })), 0.03), [S.key, games.length]);
  if (!games.length) return <Card><p className="empty">Win chance is figured from tracked matches. Track a match and it shows here.</p></Card>;
  const rows = [...W.by.entries()].filter(([id]) => player(id)).map(([id, x]) => ({ id, x, pm: playerMetrics(A, id).plusMinus })).sort((a, b) => b.x.plays - a.x.plays);
  const top = W.plays.slice(0, 8);
  const play = (end: string, w: "us" | "them", opp: string) => (w === "them" ? oppPlay(end, opp) || playName(end) : playName(end));
  return <>
    <Card title="Win chance added">
      <p className="small muted clutch-lead">Every rally moves the chance to win {games.length === 1 && !S.single?.setN ? "the match" : "each match"}; a point at 23–23 moves it far more than one at 3–1. <b>Own plays</b> adds up the swing of every point the player won (kills, aces, blocks) and subtracts the ones their errors gave away. <b>On court</b> is the team's swing while they played: the +/- beside it, with each point weighted by how much it mattered. In percentage points of win chance.</p>
      <div className="tbl"><table className="clutch-table">
        <thead><tr><th className="l">Player</th><th title="Win chance the player's own points added (errors subtract)">Own plays</th><th title="Points they ended that moved the chance 3 or more: how many they won">Big points</th><th title="Points won minus lost while they were on the court">+/-</th><th title="The team's win chance swing while they were on the court">On court</th><th className="l">Biggest point</th></tr></thead>
        <tbody>{rows.map(({ id, x, pm }) => { const m = x.best ? games[x.best.match]?.m : null;
          return <tr key={id} className="click" onClick={() => go("player", id)}>
            <td className="l">{playerName(id)}</td>
            <td className={"num " + (x.plays > 0.005 ? "good" : x.plays < -0.005 ? "bad" : "")}><b>{pts(x.plays)}</b></td>
            <td className="num">{x.big ? `${x.bigWon} of ${x.big}` : "—"}</td>
            <td className="num">{pm == null ? "—" : pm > 0 ? `+${pm}` : pm < 0 ? `−${-pm}` : "0"}</td>
            <td className={"num " + (x.court > 0.005 ? "good" : x.court < -0.005 ? "bad" : "")}>{x.nCourt ? pts(x.court) : "—"}</td>
            <td className="l small">{x.best && x.best.swing >= 0.01 ? <>{play(x.best.end, x.best.w, m?.opp || "Opponent")}, set {x.best.set} at {x.best.us}–{x.best.them}{games.length > 1 && m ? <span className="muted"> vs {m.opp}</span> : null} <b className="num">{pts(x.best.swing)}</b></> : <span className="muted">—</span>}</td>
          </tr>; })}</tbody>
      </table></div>
    </Card>
    {top.length > 0 && <Card title="The biggest points">
      <ol className="clutch-plays">{top.map((b, i) => { const m = games[b.match]?.m;
        return <li key={i}><i className={"mo-sw " + b.w} /><span><b>{playerName(b.p)}</b> · {play(b.end, b.w, m?.opp || "Opponent")} · set {b.set}, {b.us}–{b.them}{games.length > 1 && m ? <span className="muted"> · vs {m.opp}, {fmtDate(m.date)}</span> : null}</span><b className={"num " + (b.swing >= 0 ? "good" : "bad")}>{pts(b.swing)}</b></li>; })}</ol>
    </Card>}
  </>;
}
