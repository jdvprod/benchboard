/** Practice challenges: name a drill score ("serves in a row to zone 1", "wall sets in 60 s"), enter each player's
 *  number after practice, and see the leaderboard, personal bests and who's improving. Plus leaders from tracked
 *  practice sessions. Players and parents on the team see the boards (view-only). */
import { useMemo, useState } from "react";
import { matchesOf, replayOf, setTeamPatch, team, teamPlayers, todayISO, toast, uid } from "../../data/store";
import type { Challenge } from "../../data/model";
import { isViewer } from "../../app/viewAs";
import { Card, ConfirmButton, Seg } from "../../ui/kit";
import { leaderboard, practiceLeaders } from "./leaderboards";

const PRESETS: [string, string, "high" | "low"][] = [["Serves in a row", "in a row", "high"], ["Serve targets hit (of 10)", "of 10", "high"], ["Passes to target (of 20)", "of 20", "high"], ["Wall sets in 60 seconds", "sets", "high"], ["Approach jump touch", "in", "high"], ["Suicide sprint", "sec", "low"]];
const nm = (id: string) => { const p = teamPlayers().find((x) => x.id === id); return p ? `#${p.num} ${p.first}` : "Former player"; };

export function Challenges() {
  const t = team()!, list = (t.challenges || []).filter((c) => !c.done), viewer = isViewer(t.id);
  const [tab, setTab] = useState<"boards" | "practice">("boards"), [open, setOpen] = useState<string | null>(list[0]?.id || null), [making, setMaking] = useState(false);
  const save = (cs: Challenge[]) => setTeamPatch({ challenges: cs });
  const all = t.challenges || [];
  const sets = useMemo(() => { const since = new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10); return matchesOf().filter((m) => m.kind !== "match" && m.date >= since).flatMap((m) => replayOf(m)?.sets || []); }, [t.id]);
  const leaders = useMemo(() => practiceLeaders(sets), [sets]);
  return <div className="stack">
    <Seg value={tab} onChange={setTab} options={[["boards", "Challenges"], ["practice", "Practice leaders"]]} label="Leaderboards" />
    {tab === "practice" ? <Card title="Practice leaders, last 3 weeks">
      {leaders.length ? <div className="ch-leaders">{leaders.map((L) => <div key={L.title}><h4>{L.title}</h4><ol>{L.rows.map((r) => <li key={r.p}><span>{nm(r.p)}</span><b>{r.v}</b><small className="muted">{r.n}</small></li>)}</ol></div>)}</div>
        : <p className="empty">Track drill stats or a scrimmage at practice and the leaders show here (at least 10 reps each).</p>}
    </Card> : <>
      {!viewer && (making ? <NewChallenge onSave={(c) => { save([...all, c]); setOpen(c.id); setMaking(false); toast("Challenge added. Enter scores after practice."); }} onCancel={() => setMaking(false)} />
        : <div className="row"><button className="btn primary" onClick={() => setMaking(true)}>New challenge</button></div>)}
      {!list.length && !making && <Card><p className="empty">{viewer ? "No challenges yet." : "Make a drill a competition: serves in a row, passes to target, wall sets in a minute. Enter each player's score after practice and the leaderboard keeps personal bests."}</p></Card>}
      {list.map((c) => <Board key={c.id} c={c} open={open === c.id} onOpen={() => setOpen(open === c.id ? null : c.id)} onChange={(n) => save(all.map((x) => (x.id === c.id ? n : x)))} viewer={viewer} />)}
    </>}
  </div>;
}

function NewChallenge({ onSave, onCancel }: { onSave: (c: Challenge) => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: "", unit: "", better: "high" as "high" | "low" });
  return <Card title="New challenge"><form className="stack" onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) onSave({ id: uid("ch"), name: f.name.trim(), unit: f.unit.trim(), better: f.better, entries: [] }); }}>
    <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{PRESETS.map(([n, u, b]) => <button type="button" key={n} className="btn sm" onClick={() => setF({ name: n, unit: u, better: b })}>{n}</button>)}</div>
    <label className="field"><span className="label">Name</span><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Serves in a row to zone 1" /></label>
    <div className="two"><label className="field"><span className="label">Unit (optional)</span><input className="input" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="in a row, sec, of 20" /></label>
      <label className="field"><span className="label">Best score is</span><select className="input" value={f.better} onChange={(e) => setF({ ...f, better: e.target.value as "high" | "low" })}><option value="high">Highest</option><option value="low">Lowest (times)</option></select></label></div>
    <div className="row"><button className="btn primary" disabled={!f.name.trim()}>Add challenge</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
  </form></Card>;
}

function Board({ c, open, onOpen, onChange, viewer }: { c: Challenge; open: boolean; onOpen: () => void; onChange: (c: Challenge) => void; viewer: boolean }) {
  const rows = leaderboard(c), [day, setDay] = useState(todayISO()), [vals, setVals] = useState<Record<string, string>>({}), [entering, setEntering] = useState(false);
  const roster = teamPlayers().filter((p) => p.active !== false);
  const record = () => {
    const add = Object.entries(vals).map(([p, v]) => ({ p, v: parseFloat(v), d: day })).filter((e) => isFinite(e.v));
    if (!add.length) return;
    const kept = c.entries.filter((e) => !(e.d === day && add.some((a) => a.p === e.p)));
    const next = { ...c, entries: [...kept, ...add] }, pbs = leaderboard(next).filter((r) => r.pb && r.lastDay === day);
    onChange(next); setVals({}); setEntering(false);
    toast(`${add.length} ${add.length === 1 ? "score" : "scores"} saved${pbs.length ? `. New personal best: ${pbs.map((r) => nm(r.p)).join(", ")}` : ""}.`);
  };
  return <Card title={<button className="linkish" aria-expanded={open} onClick={onOpen}>{c.name}</button>} actions={!viewer && open ? <ConfirmButton className="btn sm ghost" confirmText="End this challenge? It leaves the list." onConfirm={() => onChange({ ...c, done: true })}>End</ConfirmButton> : <span className="small muted">{rows[0] ? `Leader: ${nm(rows[0].p)} ${rows[0].best}${c.unit ? " " + c.unit : ""}` : "No scores yet"}</span>}>
    {open && <>
      {rows.length > 0 && <ol className="ch-board" aria-label={`${c.name} leaderboard`}>{rows.map((r, i) => <li key={r.p} className={i < 3 ? "top" : ""}><span className="ch-rank">{i + 1}</span><span>{nm(r.p)}{r.pb && <b className="ch-pb"> New best</b>}</span><b>{r.best}{c.unit ? <small> {c.unit}</small> : null}</b><small className="muted">last {r.last} · {r.tries} {r.tries === 1 ? "try" : "tries"}</small></li>)}</ol>}
      {!viewer && (entering ? <div className="stack ch-enter">
        <label className="field" style={{ maxWidth: 200 }}><span className="label">Day</span><input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <div className="ch-grid">{roster.map((p) => <label key={p.id}><span>#{p.num} {p.first}</span><input className="input" inputMode="decimal" aria-label={`${c.name}: ${p.first}`} value={vals[p.id] ?? ""} onChange={(e) => setVals({ ...vals, [p.id]: e.target.value })} /></label>)}</div>
        <div className="row"><button className="btn primary" onClick={record}>Save scores</button><button className="btn" onClick={() => setEntering(false)}>Cancel</button></div>
      </div> : <div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => setEntering(true)}>Enter scores</button></div>)}
    </>}
  </Card>;
}
