/** Admin → Growth: weekly active teams, retention and the rest, from admin_growth (schema v41). */
import { useEffect, useRef, useState } from "react";
import { rpc } from "../../cloud/client";
import { toast } from "../../data/store";
import { Card, copyText } from "../../ui/kit";
import { applicationText, GrowthWeek, summarize } from "./growthData";

const pct = (x: number | null) => (x == null ? "—" : Math.round(x * 100) + "%");
const short = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Active teams per week: one series, so one color and no legend; the last full week is labeled, the rest have tooltips. */
function Bars({ weeks }: { weeks: GrowthWeek[] }) {
  const [hover, setHover] = useState<number | null>(null), box = useRef<HTMLDivElement>(null), [W, setW] = useState(640);
  useEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => setW(Math.max(240, el.clientWidth))); ro.observe(el); return () => ro.disconnect(); }, []);
  const H = 160, pad = 22, max = Math.max(1, ...weeks.map((w) => w.active)), bw = (W - 8) / weeks.length;
  const y = (v: number) => H - pad - (v / max) * (H - pad - 14);
  const lastFull = weeks.length - 2;
  return <div className="gr-chart" ref={box} onMouseLeave={() => setHover(null)}>
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Active teams per week, ${weeks.length} weeks. Last full week: ${weeks[lastFull]?.active ?? 0}.`}>
      <line x1="0" x2={W} y1={H - pad} y2={H - pad} className="gr-base" />
      {weeks.map((w, i) => { const x = 4 + i * bw, h = Math.max(0, H - pad - y(w.active)), partial = i === weeks.length - 1;
        return <g key={w.week} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`Week of ${short(w.week)}: ${w.active} active teams${partial ? " so far" : ""}`}>
          <rect x={x} y={0} width={bw} height={H} fill="transparent" />
          {h > 0 && <path className={"gr-bar" + (partial ? " partial" : "")} d={`M${x + 1} ${H - pad} V${y(w.active) + 4} q0 -4 4 -4 H${x + bw - 5} q4 0 4 4 V${H - pad} Z`} />}
          {(i === lastFull || i === 0) && <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="gr-tick">{short(w.week)}</text>}
          {i === lastFull && <text x={x + bw / 2} y={y(w.active) - 6} textAnchor="middle" className="gr-val">{w.active}</text>}
        </g>; })}
    </svg>
    {hover != null && <div className="gr-tip" role="status">Week of {short(weeks[hover].week)}{hover === weeks.length - 1 ? " (so far)" : ""}: <b>{weeks[hover].active}</b> active · {weeks[hover].prev ? pct(weeks[hover].kept / weeks[hover].prev) + " came back" : "no week before"}</div>}
  </div>;
}

export function GrowthCard() {
  const [d, setD] = useState<{ weeks: GrowthWeek[]; followersTotal: number; teamsTotal: number } | null>(null), [err, setErr] = useState("");
  useEffect(() => { rpc("admin_growth", { weeks: 12 }).then(setD).catch((e: any) => setErr(/admin_growth|function/i.test(e?.message || "") ? "Run supabase/schema.sql (version 41) to see growth numbers." : e?.message || "Couldn't load growth numbers.")); }, []);
  if (err) return <Card title="Growth"><p className="small muted">{err}</p></Card>;
  if (!d) return <Card title="Growth"><p className="small muted">Loading…</p></Card>;
  const s = summarize(d.weeks, d.followersTotal, d.teamsTotal), rows = d.weeks.slice().reverse();
  return <Card title="Growth" actions={<button className="btn sm" onClick={() => copyText(applicationText(s)).then((ok) => toast(ok ? "Copied: paste it into an application or update" : "Couldn't copy"))}>Copy for an application</button>}>
    <p className="small muted" style={{ marginTop: 0 }}>A team is active in a week if it tracked a match (with plays) or held a practice. "Came back" is the share of the week before's active teams that were active again.</p>
    <div className="gr-kpis">
      <div><b className="num">{s.active}</b><span>active teams last week</span></div>
      <div><b className="num">{s.growth == null ? "—" : (s.growth >= 0 ? "+" : "") + pct(s.growth)}</b><span>vs four weeks earlier{s.weekly != null ? ` (${pct(s.weekly)}/week)` : ""}</span></div>
      <div><b className="num">{pct(s.retention)}</b><span>came back the next week (last 4 weeks)</span></div>
      <div><b className="num">{s.matches4}</b><span>matches tracked (last 4 weeks)</span></div>
    </div>
    <Bars weeks={d.weeks} />
    <div className="tbl"><table className="gr-t">
      <thead><tr><th className="l">Week of</th><th>Active</th><th>Came back</th><th>Matches</th><th>New teams</th><th>New accounts</th><th>Live followers</th><th>Helper links</th><th>Announcements</th></tr></thead>
      <tbody>{rows.map((w, i) => <tr key={w.week}><td className="l">{short(w.week)}{i === 0 ? " (so far)" : ""}</td><td>{w.active}</td><td>{w.prev ? `${w.kept}/${w.prev}` : "—"}</td><td>{w.matches}</td><td>{w.newTeams}</td><td>{w.newUsers}</td><td>{w.followers}</td><td>{w.helperLinks}</td><td>{w.posts}</td></tr>)}</tbody>
    </table></div>
  </Card>;
}
