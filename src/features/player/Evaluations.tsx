/** Skill evaluations: the coach rates each skill 1–5 and writes what's going well and what to work on. Saved with the
 *  player; "Send" delivers it as a note to the player's and parents' linked accounts with a phone heads-up. */
import { useState } from "react";
import { cloudAvailable, CloudError, currentUser, rpc, userMeta } from "../../cloud/client";
import { isLinked, roleOn } from "../../cloud/sync";
import { isViewer } from "../../app/viewAs";
import { patch, player, team, todayISO, toast, uid } from "../../data/store";
import { Evaluation } from "../../data/model";
import { Card, ConfirmButton, fmtDate } from "../../ui/kit";
import { esc, PRINT_CSS, printHtml } from "../../ui/print";
import { noteHeadsUp } from "../notes/NotesPage";

export const SKILLS = ["Serving", "Passing", "Setting", "Attacking", "Blocking", "Defense", "Effort", "Communication"] as const;
const WORDS = ["", "Beginning", "Developing", "Solid", "Strong", "Excellent"];

/** The evaluation as plain text for the note (and the change since the last one). Pure. */
export function evalText(e: Evaluation, prev: Evaluation | undefined, name: string): string {
  const rows = SKILLS.filter((k) => e.r[k]).map((k) => {
    const d = prev?.r[k] ? e.r[k] - prev.r[k] : 0;
    return `${k}: ${e.r[k]}/5 ${WORDS[e.r[k]].toLowerCase()}${d > 0 ? ` (up from ${prev!.r[k]})` : d < 0 ? ` (down from ${prev!.r[k]})` : ""}`;
  });
  return [`${name}'s evaluation, ${fmtDate(e.date)}`, "", ...rows, "", e.good.trim() ? "Going well: " + e.good.trim() : "", e.work.trim() ? "Work on: " + e.work.trim() : ""].filter((x, i, a) => x || (i > 0 && a[i - 1])).join("\n").trim();
}

export function Evaluations({ id }: { id: string }) {
  const t = team()!, p = player(id)!, list = p.evals || [];
  const coach = !isViewer(t.id) && ["owner", "coach"].includes(roleOn(t.id) || "owner");
  const canSend = cloudAvailable() && !!currentUser() && isLinked(t.id) && !t.sample;
  const [f, setF] = useState<Evaluation | null>(null), [busy, setBusy] = useState(false), [open, setOpen] = useState<string | null>(null);
  if (!coach) return null;
  const last = list[0], prevOf = (e: Evaluation) => list[list.findIndex((x) => x.id === e.id) + 1];
  const start = () => setF({ id: uid("ev"), date: todayISO(), r: { ...(last?.r || {}) }, good: "", work: "", by: userMeta().name || undefined });
  const save = async (send: boolean) => {
    if (!f) return;
    const e = { ...f }, next = [e, ...list.filter((x) => x.id !== e.id)];
    if (send) {
      setBusy(true);
      try {
        const nid: string = await rpc("team_note_save", { t: t.id, nid: null, k: "general", ab: "", mid: "", ti: `Evaluation · ${fmtDate(e.date)}`, bo: evalText(e, list.find((x) => x.id !== e.id), p.first), aud: "players", ps: [id], grp: null });
        e.sent = nid; next[0] = e; noteHeadsUp(t.id, t.name, nid, "an evaluation");
        toast(`Sent to ${p.first} and family.`);
      } catch (x) { toast(x instanceof CloudError ? x.message : "Couldn't send it. Saved here; try again later."); }
      setBusy(false);
    } else toast("Evaluation saved.");
    patch("players", id, { evals: next.slice(0, 40) }); setF(null);
  };
  const print = (e: Evaluation) => printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(p.first)} evaluation</title><style>${PRINT_CSS}.bar{display:inline-block;height:10px;background:#000;border-radius:3px;vertical-align:middle}</style></head><body><main>
<h1>${esc(p.first)} ${esc(p.last)}</h1><p class="mut">${esc(t.name)} · evaluation ${esc(fmtDate(e.date))}${e.by ? " · " + esc(e.by) : ""}</p>
<table><tbody>${SKILLS.filter((k) => e.r[k]).map((k) => `<tr><td>${k}</td><td><span class="bar" style="width:${e.r[k] * 28}px"></span> ${e.r[k]}/5</td><td class="mut">${WORDS[e.r[k]]}</td></tr>`).join("")}</tbody></table>
${e.good.trim() ? `<h2>Going well</h2><p>${esc(e.good)}</p>` : ""}${e.work.trim() ? `<h2>Work on</h2><p>${esc(e.work)}</p>` : ""}<footer>FloorCall</footer></main></body></html>`);

  return <Card title="Evaluations" actions={!f ? <button className="btn sm" onClick={start}>New evaluation</button> : undefined}>
    {f ? <div className="stack ev-form">
      <div className="ev-grid" role="group" aria-label="Skill ratings">{SKILLS.map((k) => <div key={k} className="ev-row"><span>{k}</span>
        <span className="ev-dots" role="radiogroup" aria-label={k}>{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={f.r[k] === n} aria-label={`${k} ${n} of 5, ${WORDS[n]}`} title={WORDS[n]} className={(f.r[k] || 0) >= n ? "on" : ""} onClick={() => setF({ ...f, r: { ...f.r, [k]: f.r[k] === n ? 0 : n } })}>{n}</button>)}</span>
        <small className="muted">{WORDS[f.r[k] || 0]}</small></div>)}</div>
      <label className="field"><span className="label">Going well</span><textarea className="input" rows={2} value={f.good} onChange={(e) => setF({ ...f, good: e.target.value })} placeholder="Serve receive in rotation 1; calling the ball early" /></label>
      <label className="field"><span className="label">Work on</span><textarea className="input" rows={2} value={f.work} onChange={(e) => setF({ ...f, work: e.target.value })} placeholder="Approach footwork; 10 extra jump serves before practice" /></label>
      <div className="row" style={{ flexWrap: "wrap" }}>
        {canSend && <button className="btn primary" disabled={busy || !SKILLS.some((k) => f.r[k])} onClick={() => save(true)}>{busy ? "Sending…" : `Save and send to ${p.first} and family`}</button>}
        <button className={"btn" + (canSend ? "" : " primary")} disabled={busy || !SKILLS.some((k) => f.r[k])} onClick={() => save(false)}>Save</button>
        <button className="btn ghost" onClick={() => setF(null)}>Cancel</button></div>
      {!canSend && <p className="small muted" style={{ margin: 0 }}>To send evaluations to players and parents, sync the team and link their accounts (Notes → Who reads what). You can still save and print them.</p>}
    </div> : !list.length ? <p className="small muted" style={{ margin: 0 }}>Rate {p.first}'s skills 1 to 5, add what's going well and what to work on, and send it to {p.first} and family. Each one shows the change since the last.</p>
      : <ul className="ev-list">{list.map((e) => { const prev = prevOf(e), op = open === e.id || (open === null && e === last); return <li key={e.id}>
        <button className="linkish ev-head" aria-expanded={op} onClick={() => setOpen(op ? "" : e.id)}><b>{fmtDate(e.date)}</b> <span className="muted small">{e.sent ? "sent to the family" : "not sent"}{e.by ? " · " + e.by : ""}</span></button>
        {op && <div className="ev-body">
          <div className="ev-grid">{SKILLS.filter((k) => e.r[k]).map((k) => { const d = prev?.r[k] ? e.r[k] - prev.r[k] : 0; return <div key={k} className="ev-row"><span>{k}</span><span className="ev-bar" aria-label={`${e.r[k]} of 5`}><i style={{ width: e.r[k] * 20 + "%" }} /></span><small>{e.r[k]}/5{d ? <b className={d > 0 ? "up" : "down"}> {d > 0 ? "▲" : "▼"}{Math.abs(d)}</b> : null}</small></div>; })}</div>
          {e.good && <p className="small" style={{ margin: "6px 0 0" }}><b>Going well:</b> {e.good}</p>}
          {e.work && <p className="small" style={{ margin: "4px 0 0" }}><b>Work on:</b> {e.work}</p>}
          <div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => print(e)}>Print or PDF</button>
            <ConfirmButton className="btn sm ghost" confirmText="Delete this evaluation here? (A sent note stays in Notes.)" onConfirm={() => patch("players", id, { evals: list.filter((x) => x.id !== e.id) })}>Delete</ConfirmButton></div>
        </div>}
      </li>; })}</ul>}
  </Card>;
}
