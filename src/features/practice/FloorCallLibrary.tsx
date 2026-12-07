/** FloorCall's drill library, inside Practice: more than 350 drills for every skill, plus blocking, team play, strength and
 * jumping, and the mental game, beginner to advanced. Coaches add any of them to the team's own drills in one tap, or
 * send them to the players (who see them under "From your coach" on the team page). Replaces the old Academy site. */
import { useEffect, useMemo, useState } from "react";
import { AREAS, LEVELS, LIBRARY, type Level, type LibDrill } from "../../drills/content";
import { DRILL_CATEGORIES, type Drill } from "../../data/model";
import { drillsOf, save, team, toast, uid } from "../../data/store";
import { isLinked } from "../../cloud/sync";
import { fn, rpc, userMeta } from "../../cloud/client";
import { siteUrl } from "../../cloud/links";
import { isViewer } from "../../app/viewAs";
import { Card, Seg } from "../../ui/kit";

/** The drill as the team's own: the steps and coaching points become its description. */
export const asTeamDrill = (d: LibDrill, teamId: string): Drill => ({
  id: uid("d"), teamId, name: d.name, category: (DRILL_CATEGORIES as readonly string[]).includes(d.category) ? d.category : "Game play",
  minutes: d.minutes, focus: [], ...(d.for ? { for: d.for } : {}),
  description: [d.needs, ...d.how.map((x, i) => `${i + 1}. ${x}`), ...(d.points.length ? ["Coach: " + d.points.join(" ")] : [])].join("\n").slice(0, 2000),
});

/** Drills sent to a team's players, from the cloud (any member can read them). */
export function useTeamPicks(teamId: string | undefined) {
  const [picks, setPicks] = useState<{ drill: string; note: string | null; at: string }[] | null>(null);
  const load = async () => { if (!teamId || !isLinked(teamId)) { setPicks([]); return; } try { setPicks(await rpc("team_drill_list", { t: teamId })); } catch { setPicks([]); } };
  useEffect(() => { void load(); }, [teamId]);
  return { picks, reload: load };
}

export function FloorCallLibrary() {
  const t = team()!, linked = isLinked(t.id), coach = !isViewer(t.id);
  const [q, setQ] = useState(""), [area, setArea] = useState(""), [lvl, setLvl] = useState<Level | "">(""), [who, setWho] = useState<"" | "coach" | "player">("");
  const [open, setOpen] = useState<string | null>(null), [more, setMore] = useState(30), [sentOnly, setSentOnly] = useState(false), [busy, setBusy] = useState("");
  // sending: a note to the players, and (by default) an announcement on the team page that notifies everyone following
  const [sending, setSending] = useState<string | null>(null), [note, setNote] = useState(""), [post, setPost] = useState(true);
  const { picks, reload } = useTeamPicks(t.id), sent = new Set((picks || []).map((p) => p.drill));
  const mine = new Set(drillsOf().map((d) => d.name.toLowerCase()));
  const fits = (d: LibDrill) => !d.for || !t.gender || t.gender === "coed" || d.for === t.gender;
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return LIBRARY.filter((d) => fits(d) && (!area || d.area === area) && (!lvl || d.level === lvl) && (!who || d.who === who) && (!sentOnly || sent.has(d.id))
      && words.every((w) => (d.name + " " + d.areaName + " " + d.needs + " " + d.how.join(" ")).toLowerCase().includes(w)));
  }, [q, area, lvl, who, sentOnly, picks]);
  const send = async (d: LibDrill, on: boolean) => {
    setBusy(d.id); const n = note.trim();
    try {
      await rpc("team_pick_drill", { t: t.id, drill: d.id, pick: on, note: on && n ? n : null }); await reload();
      let told = 0;
      if (on && post) {
        // the announcement carries the drill itself, so families following on Live have it too
        const body = [`New drill from ${userMeta().name || "your coach"}: ${d.name} (${d.areaName}, ${d.minutes} min).`, n, d.needs ? `You need: ${d.needs}` : "", ...d.how.map((x, i) => `${i + 1}. ${x}`), d.points.length ? `Focus on: ${d.points.join(" ")}` : ""].filter(Boolean).join("\n").slice(0, 1990);
        const pp: { id: string } = await rpc("post_send", { t: t.id, b: body, pin: false });
        const r = await fn("notify", { action: "send", team_id: t.id, match_id: pp.id, kind: "post", title: `${t.name}: a new drill`, body: `${d.name}${n ? ". " + n : ""}`.slice(0, 200), base: siteUrl("live") }).catch(() => null);
        told = r?.sent || 0;
      }
      toast(on ? `Sent “${d.name}” to your players${post ? `, posted on the team page${told ? ` and ${told} ${told === 1 ? "phone" : "phones"} notified` : ""}` : ""}` : `Took “${d.name}” back`);
      setSending(null); setNote("");
    } catch (e: any) { toast(e?.message || "Couldn't send it. Check your connection."); }
    setBusy("");
  };
  const add = (d: LibDrill) => { save("drills", asTeamDrill(d, t.id)); toast(`“${d.name}” is in your drills, ready for any plan`); };
  return <Card title="FloorCall drills">
    <p className="small muted fl-lead">{LIBRARY.length} drills for every skill, team play, strength and jumping, and the mental game. Add one to your drills for a practice plan, or send it to your players: they'll see it on the team page under “From your coach”.</p>
    {coach && !linked && <p className="small fl-note">To send drills to your players, share your team first (Team page, Share with your staff and players). Adding to your own drills works now.</p>}
    <div className="fl-filters">
      <input className="input" type="search" placeholder="Search drills" value={q} onChange={(e) => { setQ(e.target.value); setMore(30); }} aria-label="Search drills" />
      <select className="input" value={area} onChange={(e) => { setArea(e.target.value); setMore(30); }} aria-label="Skill or area"><option value="">Every skill and area</option>{AREAS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
      <Seg value={lvl} onChange={(v) => { setLvl(v); setMore(30); }} options={[["", "All levels"], ...LEVELS.map((l) => [l, l] as [Level, string])]} label="Level" />
      <Seg value={who} onChange={(v) => { setWho(v); setMore(30); }} options={[["", "Any"], ["coach", "Team practice"], ["player", "On their own"]]} label="Drill for" />
      {linked && (picks?.length || 0) > 0 && <button className="btn sm ghost" aria-pressed={sentOnly} onClick={() => setSentOnly(!sentOnly)}>Sent to players ({picks!.length})</button>}
    </div>
    {!list.length ? <p className="empty">No drills match. Try fewer words or another area.</p> : <ul className="fl-list">{list.slice(0, more).map((d) => { const on = open === d.id, isSent = sent.has(d.id), have = mine.has(d.name.toLowerCase());
      return <li key={d.id} className={on ? "open" : ""}>
        <button className="fl-row" aria-expanded={on} onClick={() => setOpen(on ? null : d.id)}>
          <span className="fl-name"><b>{d.name}</b>{isSent && <span className="tagchip">Sent</span>}{d.for && <span className="tagchip">{d.for === "girls" ? "Girls" : "Boys"}</span>}</span>
          <span className="fl-meta small muted">{d.areaName} · {d.level} · {d.minutes} min · {d.who === "player" ? "on their own" : "team"}</span>
        </button>
        {on && <div className="fl-body">
          <p className="small muted">{d.needs}</p>
          <ol>{d.how.map((x) => <li key={x}>{x}</li>)}</ol>
          {d.points.length > 0 && <><div className="label">{d.who === "player" ? "Focus on" : "Coach it"}</div><ul>{d.points.map((x) => <li key={x}>{x}</li>)}</ul></>}
          {coach && <div className="row">
            <button className="btn sm" disabled={have} onClick={() => add(d)}>{have ? "In your drills" : "Add to my drills"}</button>
            {linked && (isSent ? <button className="btn sm ghost" disabled={busy === d.id} onClick={() => send(d, false)}>{busy === d.id ? "…" : "Take back"}</button>
              : sending !== d.id && <button className="btn sm primary" onClick={() => { setSending(d.id); setNote(""); setPost(true); }}>Send to players</button>)}
          </div>}
          {coach && linked && sending === d.id && !isSent && <form className="fl-send" onSubmit={(e) => { e.preventDefault(); void send(d, true); }}>
            <label className="label" htmlFor={"fl-note-" + d.id}>Note to your players (optional)</label>
            <textarea id={"fl-note-" + d.id} className="input" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="10 minutes a day before Thursday's practice" />
            <label className="fl-check"><input type="checkbox" checked={post} onChange={(e) => setPost(e.target.checked)} /> Post it on the team page and notify everyone following the team</label>
            <div className="row"><button className="btn sm primary" disabled={busy === d.id}>{busy === d.id ? "Sending…" : "Send"}</button><button type="button" className="btn sm ghost" onClick={() => setSending(null)}>Cancel</button></div>
          </form>}
        </div>}
      </li>; })}</ul>}
    {list.length > more && <button className="btn sm ghost" onClick={() => setMore(more + 40)}>Show more ({list.length - more} left)</button>}
  </Card>;
}

/** On the team page for players and parents: the drills their coaches sent. */
export function FromCoach({ teamId }: { teamId: string }) {
  const { picks } = useTeamPicks(teamId), [open, setOpen] = useState<string | null>(null);
  const list = (picks || []).map((p) => ({ p, d: LIBRARY.find((x) => x.id === p.drill) })).filter((x): x is { p: (typeof x)["p"]; d: LibDrill } => !!x.d).sort((a, b) => b.p.at.localeCompare(a.p.at));
  const when = (at: string) => new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  if (!list.length) return null;
  return <Card title="From your coach">
    <p className="small muted fl-lead">Drills your coaches sent. Tap one for how to do it.</p>
    <ul className="fl-list">{list.map(({ p, d }) => { const on = open === d.id; return <li key={d.id} className={on ? "open" : ""}>
      <button className="fl-row" aria-expanded={on} onClick={() => setOpen(on ? null : d.id)}><span className="fl-name"><b>{d.name}</b></span><span className="fl-meta small muted">{d.areaName} · {d.minutes} min · sent {when(p.at)}</span>{p.note && !on && <span className="fl-peek small">{p.note}</span>}</button>
      {on && <div className="fl-body">{p.note && <p className="fl-coachnote"><b>From your coach:</b> {p.note}</p>}<p className="small muted">{d.needs}</p><ol>{d.how.map((x) => <li key={x}>{x}</li>)}</ol>
        {d.points.length > 0 && <><div className="label">Focus on</div><ul>{d.points.map((x) => <li key={x}>{x}</li>)}</ul></>}</div>}
    </li>; })}</ul>
  </Card>;
}
