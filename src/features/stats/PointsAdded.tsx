/** Points added: what every touch did to the chance of winning its rally, summed per player and skill, in points.
 * Passes, digs and serves in play count too, not only the plays that end a rally. */
import { useMemo } from "react";
import type { Agg } from "../../sports/volleyball/engine";
import { fmtPts, pointsAdded } from "../../sports/volleyball/epa";
import { playerMetrics } from "../../sports/volleyball/metrics";
import { player, playerName } from "../../data/store";
import { go } from "../../app/router";
import { Card } from "../../ui/kit";
import type { Scope } from "./scope";

const pct = (x: number) => Math.round(x * 100) + "%";
const SK = [["serve", "Serve"], ["pass", "Pass"], ["attack", "Attack"], ["block", "Block"], ["dig", "Dig"], ["other", "Other"]] as const;

export function PointsAddedView({ S, A }: { S: Scope; A: Agg }) {
  const E = useMemo(() => pointsAdded(S.items.map(({ R }) => (S.single?.setN ? R.log.filter((e) => e.set === S.single!.setN) : R.log))), [S.key]);
  if (E.rallies < 5) return <Card><p className="empty">Points added is figured from tracked rallies. Track a match or a scrimmage and it shows here.</p></Card>;
  const rows = [...E.by.entries()].filter(([id]) => player(id)).map(([id, x]) => ({ id, x, sets: playerMetrics(A, id).sets || 0 })).sort((a, b) => b.x.total - a.x.total);
  const cls = (v: number) => "num " + (v > 0.05 ? "good" : v < -0.05 ? "bad" : "");
  const r = E.rates;
  return <>
    <Card title="Points added">
      <p className="small muted clutch-lead">Every touch, valued by what it did to the chance of winning that rally. A 3 pass is worth more than a 1 pass because this team wins more rallies after it; a dig is worth the share of dug balls this team goes on to win. Kills, aces and blocks add, errors subtract. Added up, it's points: +3.0 means about three points this player won for the team beyond what an average touch in the same spot would.</p>
      <div className="tbl"><table className="clutch-table epa-table">
        <thead><tr><th className="l">Player</th><th title="All touches">Total</th><th title="Per set played">Per set</th>{SK.map(([k, l]) => <th key={k}>{l}</th>)}<th title="Touches counted">Touches</th></tr></thead>
        <tbody>{rows.map(({ id, x, sets }) => <tr key={id} className="click" onClick={() => go("player", id)}>
          <td className="l">{playerName(id)}</td>
          <td className={cls(x.total)}><b>{fmtPts(x.total)}</b></td>
          <td className={cls(sets ? x.total / sets : 0)}>{sets ? fmtPts(x.total / sets) : "—"}</td>
          {SK.map(([k]) => <td key={k} className={cls(x[k])}>{Math.abs(x[k]) < 0.05 && !x[k] ? "—" : fmtPts(x[k])}</td>)}
          <td className="num muted">{x.touches}</td>
        </tr>)}</tbody>
        <tfoot><tr><td className="l"><b>Team</b></td><td className={cls(E.team.total)}><b>{fmtPts(E.team.total)}</b></td><td />{SK.map(([k]) => <td key={k} className={cls(E.team[k])}>{fmtPts(E.team[k])}</td>)}<td className="num muted">{E.team.touches}</td></tr></tfoot>
      </table></div>
    </Card>
    <Card title="What each moment is worth">
      <p className="small muted">How often this team won the rally from each spot, over {E.rallies} rallies{E.rallies < 150 ? " (pulled toward typical numbers until there are more)" : ""}.</p>
      <ul className="epa-rates">
        <li><span>After a 3 pass</span><b>{pct(r.pass.P3)}</b></li><li><span>After a 2 pass</span><b>{pct(r.pass.P2)}</b></li><li><span>After a 1 pass</span><b>{pct(r.pass.P1)}</b></li>
        <li><span>Serving</span><b>{pct(r.srv)}</b></li><li><span>After our serve goes in</span><b>{pct(r.srvIn)}</b></li>
        <li><span>When we swing</span><b>{pct(r.att)}</b></li><li><span>After a swing they keep in play</span><b>{pct(r.attIn)}</b></li>
        <li><span>Facing their attack</span><b>{pct(r.def)}</b></li><li><span>After a dig</span><b>{pct(r.dig)}</b></li>
      </ul>
      <p className="keys">The gap between a 3 pass and a 1 pass is what passing is worth to this team: {Math.round((r.pass.P3 - r.pass.P1) * 100)} rallies in 100.</p>
    </Card>
  </>;
}
