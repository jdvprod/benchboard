/**
 * Type in a box score: for a match kept on paper (a dead iPad, a scorebook statistician) or by another program with no
 * export. One row per player, the usual box-score columns; it becomes a stats-only match like an import, so it counts in
 * the season, player pages and MaxPreps, without inventing a play-by-play.
 */
import { useState } from "react";
import { importMatch, team, teamPlayers, toast, todayISO } from "../../data/store";
import { Field, Line, matchEvents, parseSetScores, formatFrom } from "../../import/statsImport";

/** The columns, in scorebook order. */
export const BOX_COLS: [Field, string, string][] = [
  ["K", "K", "Kills"], ["AE", "E", "Attack errors"], ["TA", "TA", "Attack attempts (all swings)"], ["AST", "Ast", "Assists"],
  ["SA", "SA", "Aces"], ["SE", "SE", "Serve errors"],
  ["R3", "P3", "Passes rated 3"], ["R2", "P2", "Passes rated 2"], ["R1", "P1", "Passes rated 1"], ["R0", "P0", "Passes rated 0 (aced)"], ["D", "Dig", "Digs"], ["BS", "BS", "Solo blocks"], ["BA", "BA", "Block assists"],
];

/** What's wrong with a row, if anything: attempts must cover kills and errors. */
export function rowProblem(v: Partial<Record<Field, number>>): string | null {
  const K = v.K || 0, AE = v.AE || 0, TA = v.TA;
  if (TA != null && TA > 0 && TA < K + AE) return `attempts (${TA}) are fewer than kills plus errors (${K + AE})`;
  return null;
}

export function TypeBoxScore({ onDone }: { onDone: () => void }) {
  const t = team()!, ps = teamPlayers().filter((p) => p.active).sort((a, b) => (+a.num || 0) - (+b.num || 0));
  const [opp, setOpp] = useState(""), [date, setDate] = useState(todayISO()), [scores, setScores] = useState("");
  const [v, setV] = useState<Record<string, Partial<Record<Field, number>>>>({});
  const set = (pid: string, f: Field, s: string) => setV((x) => { const n = s.trim() === "" ? undefined : Math.max(0, Math.min(999, Math.round(+s) || 0)); return { ...x, [pid]: { ...x[pid], [f]: n } }; });
  const sc = parseSetScores(scores);
  const filled = ps.filter((p) => Object.values(v[p.id] || {}).some((n) => (n || 0) > 0));
  const problems = filled.map((p) => [p, rowProblem(v[p.id] || {})] as const).filter((x) => x[1]);
  const save = () => {
    // a blank attempts box means only the kills and errors were counted
    const lines: Line[] = filled.map((p) => { const x = { ...v[p.id] }; if (x.TA == null) x.TA = (x.K || 0) + (x.AE || 0); return { num: p.num, first: p.first, last: p.last, pos: p.pos, v: x }; });
    const ids = new Map(lines.map((l, i) => [l, filled[i].id]));
    const { bestOf, setTo } = formatFrom(sc);
    importMatch({ opp: opp.trim() || "Opponent", date, bestOf, setTo, imported: { source: "Typed in", file: "", at: Date.now() }, events: matchEvents({ opp: opp.trim(), date, scores: sc, season: false, lines }, (l) => ids.get(l) || null, new Set()) as any });
    toast(`Saved: ${t.name} vs ${opp.trim() || "Opponent"}, ${filled.length} ${filled.length === 1 ? "player" : "players"}. It counts in Stats and on player pages.`);
    onDone();
  };
  if (!ps.length) return <p className="small muted">Add your roster first, then type in the box score.</p>;
  return <div className="stack tbs">
    <p className="small" style={{ margin: 0 }}>For a match kept on paper. Type each player's totals; empty boxes count as zero. It saves as a stats-only match, so it adds to the season, player pages and MaxPreps, with no play-by-play made up.</p>
    <div className="row">
      <label className="field" style={{ flex: "1 1 160px" }}><span className="label">Opponent</span><input className="input" value={opp} onChange={(e) => setOpp(e.target.value)} placeholder="e.g. Buchanan" /></label>
      <label className="field" style={{ flex: "0 1 170px" }}><span className="label">Date</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="field" style={{ flex: "1 1 200px" }}><span className="label">Set scores, ours first</span><input className="input" value={scores} onChange={(e) => setScores(e.target.value)} placeholder="25-20, 22-25, 15-11" /></label>
    </div>
    <div className="tbl tbs-grid"><table>
      <thead><tr><th className="l">Player</th>{BOX_COLS.map(([f, l, long]) => <th key={f} title={long}>{l}</th>)}</tr></thead>
      <tbody>{ps.map((p) => <tr key={p.id}><td className="l">#{p.num} {p.first}</td>{BOX_COLS.map(([f, , long]) =>
        <td key={f}><input className="input tbs-n" inputMode="numeric" pattern="[0-9]*" aria-label={`${long}, #${p.num} ${p.first}`} value={v[p.id]?.[f] ?? ""} onChange={(e) => set(p.id, f, e.target.value)} /></td>)}</tr>)}</tbody>
    </table></div>
    {problems.length > 0 && <div className="banner warn" role="alert"><p>Check {problems.map(([p, why]) => `#${p.num} ${p.first}: ${why}`).join("; ")}.</p></div>}
    {scores.trim() && !sc.length && <p className="small" role="alert">Couldn't read the set scores. Write them like 25-20, 22-25.</p>}
    <div className="row">
      <button className="btn primary" disabled={!filled.length || problems.length > 0} onClick={save}>Save the box score</button>
      <button className="btn" onClick={onDone}>Cancel</button>
      <span className="small muted">{filled.length ? `${filled.length} ${filled.length === 1 ? "player" : "players"} with stats` : "Nothing typed yet"}{sc.length ? ` · ${sc.length} ${sc.length === 1 ? "set" : "sets"}` : ""}</span>
    </div>
  </div>;
}
