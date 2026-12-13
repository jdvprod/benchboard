/** How the team compares with other FloorCall teams at its level (opt-in, anonymous team totals). */
import { useEffect, useState } from "react";
import { cloudAvailable, currentUser, rpc } from "../../cloud/client";
import { isLinked, roleOn } from "../../cloud/sync";
import { isViewer } from "../../app/viewAs";
import { go } from "../../app/router";
import { setTeamPatch, team, toast } from "../../data/store";
import { Agg } from "../../sports/volleyball/engine";
import { teamMetrics } from "../../sports/volleyball/metrics";
import { BENCH_KEYS, BENCH_LABEL, benchRow, BenchKey, bucketLabel, bucketOf, Dist, LOWER_BETTER, percentileOf } from "../../sports/volleyball/benchmarks";
import { Card } from "../../ui/kit";

const fmt = (k: BenchKey, v: number) => (k === "hitting" ? (v < 0 ? "-" : "") + "." + String(Math.round(Math.abs(v) * 1000)).padStart(3, "0") : ["killPct", "sideOut", "earnedSO", "pointScoring", "serveIn", "digSuccess"].includes(k) ? Math.round(v * 100) + "%" : v.toFixed(k === "passAvg" ? 2 : 1));

export function Benchmarks({ A, season }: { A: Agg; season: string }) {
  const t = team()!, on = !!t.settings.bench, b = bucketOf(t.level, t.gender);
  const coach = !isViewer(t.id) && ["owner", "coach"].includes(roleOn(t.id) || "");
  const ready = cloudAvailable() && !!currentUser() && isLinked(t.id) && !t.sample;
  const [got, setGot] = useState<{ n: number; m?: Record<string, Dist> } | null>(null), [err, setErr] = useState("");
  const row = benchRow(teamMetrics(A)), sets = A.sets || 0;
  useEffect(() => {
    if (!ready || !on || !b) return;
    let gone = false;
    (async () => {
      try {
        // share this season's numbers (once a day is plenty), then read the group's
        const key = `fc-bench-${t.id}`, sig = `${b}|${season}|${sets}`;
        if (coach && sets > 0 && (localStorage.getItem(key) || "") !== sig) { await rpc("bench_submit", { t: t.id, b, ss: season, n: sets, m: row }); try { localStorage.setItem(key, sig); } catch { /* private */ } }
        const r = await rpc("bench_get", { b }); if (!gone) setGot(r || { n: 0 });
      } catch { if (!gone) setErr("Couldn't load comparisons right now."); }
    })();
    return () => { gone = true; };
  }, [ready, on, b, season, sets]);
  if (!ready) return null;
  if (!on) return coach ? <Card title="Compare with other teams">
    <p className="small" style={{ marginTop: 0 }}>See where your hitting, side-out, passing and serving rank among FloorCall teams at your level. To join, share your team's season totals: team rates only, no names, no players, never shown on their own. You can stop any time.</p>
    {b ? <button className="btn primary" onClick={() => { setTeamPatch({ settings: { ...t.settings, bench: true } }); toast("Sharing team totals. Comparisons appear once 15 teams at your level share."); }}>Share our totals and compare</button>
      : <p className="small muted">First set your team's level (like "16U Club" or "Varsity") and girls or boys in <button className="linkish" onClick={() => go("team")}>Team</button>.</p>}
  </Card> : null;
  const stop = coach ? <button className="btn sm ghost" onClick={async () => { setTeamPatch({ settings: { ...t.settings, bench: false } }); try { await rpc("bench_stop", { t: t.id }); localStorage.removeItem(`fc-bench-${t.id}`); } catch { /* next time */ } toast("Stopped sharing. Your totals were removed."); }}>Stop sharing</button> : undefined;
  if (!b) return <Card title="Compare with other teams" actions={stop}><p className="small muted">Set your team's level and girls or boys in Team to compare.</p></Card>;
  const label = bucketLabel(b);
  if (err) return <Card title={`Compared with ${label} teams`} actions={stop}><p className="hint warn">{err}</p></Card>;
  if (!got) return <Card title={`Compared with ${label} teams`} actions={stop}><p className="small muted">Loading…</p></Card>;
  if (!got.m) return <Card title={`Compared with ${label} teams`} actions={stop}><p className="small muted" style={{ margin: 0 }}>{got.n} {got.n === 1 ? "team" : "teams"} at this level share so far (counting teams with 12+ sets). Comparisons appear at 15, so no team can be singled out.</p></Card>;
  const rows = BENCH_KEYS.filter((k) => row[k] != null && got.m![k]);
  return <Card title={`Compared with ${label} teams`} actions={stop}>
    <div className="tbl"><table className="bench">
      <thead><tr><th className="l">This season</th><th>Us</th><th>Typical</th><th>Top 25%</th><th className="l">Where we rank</th></tr></thead>
      <tbody>{rows.map((k) => { const d = got.m![k], lo = !!LOWER_BETTER[k], pct = percentileOf(row[k]!, d, lo); return <tr key={k}>
        <td className="l">{BENCH_LABEL[k]}</td><td><b>{fmt(k, row[k]!)}</b></td><td>{fmt(k, d.p50)}</td><td>{fmt(k, lo ? d.p25 : d.p75)}</td>
        <td className="l"><span className="bench-bar" aria-label={`${pct}th percentile`}><i style={{ left: pct + "%" }} /></span> <small>{pct}{["th", "st", "nd", "rd"][pct % 10 > 3 || [11, 12, 13].includes(pct % 100) ? 0 : pct % 10]}</small></td></tr>; })}</tbody>
    </table></div>
    <p className="keys" style={{ marginTop: 8 }}>From {got.n} FloorCall teams at this level this year (12+ sets each). Typical is the middle team. Teams that track every touch and teams that track less both count, so read small gaps loosely.</p>
  </Card>;
}
