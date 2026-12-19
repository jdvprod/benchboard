/** The whole team's motion numbers on one screen: each player's best jump, touch, reactive strength, ball speed and
 * the landing flags, from the reps saved in the motion lab. The flags up top are the players to screen first:
 * knees caving on landings, a high tuck-jump flaw count, a leg that's behind, a landing screen with several flags. */
import { useState } from "react";
import { activePlayers, playerName } from "../../data/store";
import type { MotionRep } from "../../data/model";
import { feetInches, inches, lengthMeters } from "../../motion/mechanics";
import { Card } from "../../ui/kit";

interface Row { id: string; name: string; jump: number | null; touch: number | null; rsi: number | null; ball: number | null; tuck: number | null; knee: number | null; lsi: number | null; last: string | null; reps: number; flags: string[] }

const DAYS = 120;
const recent = (reps: MotionRep[]) => { const cut = new Date(Date.now() - DAYS * 864e5).toISOString().slice(0, 10); return reps.filter((r) => r.at >= cut); };
const best = (reps: MotionRep[], f: (r: MotionRep) => number | null | undefined) => { const v = reps.map(f).filter((x): x is number => x != null && Number.isFinite(x)); return v.length ? Math.max(...v) : null; };
const latest = (reps: MotionRep[], f: (r: MotionRep) => number | null | undefined) => { for (const r of reps) { const v = f(r); if (v != null && Number.isFinite(v)) return v; } return null; };

export function rowsFor(players: { id: string; motion?: MotionRep[]; profile?: { reach?: string } }[]): Row[] {
  return players.map((p) => {
    const reps = recent(p.motion || []), atk = reps.filter((r) => r.skill === "attack" || r.skill === "block");
    const jump = best(atk, (r) => r.jump), reach = lengthMeters(p.profile?.reach, 1.6, 3.2);
    const l = best(reps.filter((r) => r.test === "cmj-L"), (r) => r.jump), r2 = best(reps.filter((r) => r.test === "cmj-R"), (r) => r.jump);
    const row: Row = {
      id: p.id, name: playerName(p.id), jump, touch: jump != null && reach ? reach + jump : null,
      rsi: best(reps, (r) => r.m.rsi ?? r.m["tj-rsi"]), ball: best(reps.filter((r) => r.skill === "attack"), (r) => r.m["ball-speed"]),
      tuck: latest(reps, (r) => r.m["tj-score"]), knee: latest(reps, (r) => r.m.valgus), lsi: l && r2 ? Math.round((Math.min(l, r2) / Math.max(l, r2)) * 100) : null,
      last: reps[0]?.at ?? null, reps: reps.length, flags: [],
    };
    const ls = latest(reps, (r) => r.m["landing-screen"]);
    if (row.knee != null && row.knee > 10) row.flags.push(`knees cave ${Math.round(row.knee)}°`);
    if (row.tuck != null && row.tuck >= 6) row.flags.push(`${row.tuck} tuck-jump flaws`);
    if (row.lsi != null && row.lsi < 90) row.flags.push(`legs ${row.lsi}% even`);
    if (ls != null && ls >= 3) row.flags.push(`${ls} landing flags`);
    return row;
  });
}

type Col = { k: keyof Row; label: string; fmt: (v: any) => string; title?: string };
const COLS: Col[] = [
  { k: "jump", label: "Jump", fmt: (v) => `${inches(v)} in`, title: "Best approach jump (attack or block)" },
  { k: "touch", label: "Touch", fmt: feetInches, title: "Standing reach plus their best jump" },
  { k: "rsi", label: "RSI", fmt: (v) => v.toFixed(2), title: "Reactive strength: drop jump or tuck jumps" },
  { k: "ball", label: "Ball speed", fmt: (v) => `${Math.round(v * 2.237)} mph`, title: "Best ball speed off the hand on a spike" },
  { k: "tuck", label: "Tuck flaws", fmt: (v) => String(v), title: "Latest tuck jump assessment: flaws out of 9 (6 or more needs work)" },
  { k: "knee", label: "Knee caving", fmt: (v) => `${Math.round(v)}°`, title: "Latest front-view landing: how far the knees cave in (over 10° needs work)" },
  { k: "lsi", label: "Leg symmetry", fmt: (v) => `${v}%`, title: "Weaker leg's best single-leg jump as a share of the stronger (90% or more is even)" },
  { k: "last", label: "Last rep", fmt: (v) => v, title: "" },
];

export function TeamBoard() {
  const [sort, setSort] = useState<{ k: keyof Row; dir: 1 | -1 }>({ k: "jump", dir: -1 });
  const rows = rowsFor(activePlayers() as any).filter((r) => r.reps > 0);
  const lowGood = sort.k === "tuck" || sort.k === "knee";
  const sorted = [...rows].sort((a, b) => { const x = a[sort.k] as any, y = b[sort.k] as any; if (x == null && y == null) return a.name.localeCompare(b.name); if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * sort.dir; });
  const flagged = rows.filter((r) => r.flags.length);
  if (!rows.length) return <Card title="Team"><p className="muted">No reps saved in the last {DAYS} days. Analyze a rep in Technique (or a jump test) with a player picked, save it, and their numbers land here.</p></Card>;
  return <div className="stack">
    <Card title="Screen these players first">
      {flagged.length ? <ul className="mo-flags">{flagged.map((r) => <li key={r.id}><b>{r.name}</b><span>{r.flags.join(" · ")}</span></li>)}</ul>
        : <p className="muted">No landing flags in the saved reps. Keep screening: a front-view landing and 10 seconds of tuck jumps every few weeks.</p>}
      <p className="small muted">From the saved reps: knees caving on landings, the tuck jump assessment, single-leg symmetry and the landing screen. These are the patterns the knee-injury screening research watches; a physio or athletic trainer should look at anyone flagged.</p>
    </Card>
    <Card title={`Team numbers · last ${DAYS} days`}>
      <div className="tbl mo-team"><table>
        <thead><tr><th className="l">Player</th>{COLS.map((c) => <th key={c.k} title={c.title} aria-sort={sort.k === c.k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
          <button className="mo-sort" onClick={() => setSort((s) => ({ k: c.k, dir: s.k === c.k ? (s.dir === 1 ? -1 : 1) : c.k === "tuck" || c.k === "knee" ? 1 : -1 }))}>{c.label}{sort.k === c.k ? (sort.dir === 1 ? " ↑" : " ↓") : ""}</button></th>)}</tr></thead>
        <tbody>{sorted.map((r) => <tr key={r.id} className={r.flags.length ? "mo-flagged" : ""}><td className="l">{r.name}</td>{COLS.map((c) => { const v = r[c.k]; return <td key={c.k} className={v != null && ((c.k === "knee" && (v as number) > 10) || (c.k === "tuck" && (v as number) >= 6) || (c.k === "lsi" && (v as number) < 90)) ? "bad" : ""}>{v == null ? "—" : c.fmt(v)}</td>; })}</tr>)}</tbody>
      </table></div>
      <p className="small muted">{lowGood ? "Lower is better for this column." : "Tap a column to sort."} Touch needs their standing reach on their player page.</p>
    </Card>
  </div>;
}
