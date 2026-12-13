/** My schools: an athlete's recruiting list. Each program with where things stand (interested → committed), the coach,
 *  the next step and when. Kept with the account (private to the athlete), so it's on every device. */
import { useMemo, useState } from "react";
import { currentUser, updateMeta, userMeta } from "../cloud/client";

export type SchoolStatus = "interested" | "emailed" | "talking" | "visited" | "offer" | "committed" | "no";
export const STATUSES: [SchoolStatus, string][] = [["interested", "Interested"], ["emailed", "Emailed"], ["talking", "Talking"], ["visited", "Visited"], ["offer", "Offer"], ["committed", "Committed"], ["no", "Not a fit"]];
export const LEVELS = ["D1", "D2", "D3", "NAIA", "JUCO", "Other"];
export interface School { id: string; name: string; level?: string; status: SchoolStatus; coach?: string; email?: string; next?: string; due?: string; note?: string; at: number }

const KEY = "bbr-schools";
export function loadSchools(): School[] {
  const cloud = currentUser() ? (userMeta().athlete as any)?.schools : null;
  if (Array.isArray(cloud)) return cloud;
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}
let timer: any = 0;
function saveSchools(list: School[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private window */ }
  if (currentUser()) { clearTimeout(timer); timer = setTimeout(() => updateMeta({ athlete: { ...(userMeta().athlete || {}), schools: list } as any }).catch(() => {}), 800); }
}

/** What needs doing: next steps that are due (or overdue) first, then the furthest-along programs. Pure. */
export function upNext(list: School[], today: string): School[] {
  const rank = (s: School) => STATUSES.findIndex(([k]) => k === s.status);
  return list.filter((s) => s.status !== "no" && s.status !== "committed" && s.next && s.due && s.due <= today).sort((a, b) => a.due!.localeCompare(b.due!) || rank(b) - rank(a));
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fmt = (d?: string) => (d ? new Date(d + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");

export function SchoolsBody() {
  const [list, setList] = useState<School[]>(loadSchools), [edit, setEdit] = useState<School | null>(null), [filter, setFilter] = useState<SchoolStatus | "all">("all");
  const set = (l: School[]) => { setList(l); saveSchools(l); };
  const counts = useMemo(() => Object.fromEntries(STATUSES.map(([k]) => [k, list.filter((s) => s.status === k).length])), [list]);
  const due = upNext(list, today());
  const shown = list.filter((s) => filter === "all" || s.status === filter).sort((a, b) => STATUSES.findIndex(([k]) => k === b.status) - STATUSES.findIndex(([k]) => k === a.status) || a.name.localeCompare(b.name));
  const blank = (): School => ({ id: "s" + Math.random().toString(36).slice(2, 9), name: "", status: "interested", at: Date.now() });
  const save = (s: School) => { if (!s.name.trim()) return; set(list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? { ...s, name: s.name.trim() } : x)) : [...list, { ...s, name: s.name.trim() }]); setEdit(null); };
  const move = (s: School, status: SchoolStatus) => set(list.map((x) => (x.id === s.id ? { ...x, status, at: Date.now() } : x)));
  const emailHref = (s: School) => "#/emails?" + new URLSearchParams({ school: s.name, ...(s.coach ? { coach: s.coach } : {}) }).toString();

  return <>
    <section className="rg-head"><h1>My schools</h1><p>Every program you're looking at, where things stand and what's next. Private to you, saved to your account.</p></section>
    {list.length > 0 && <div className="sc-pipe" role="group" aria-label="Filter by where things stand">
      <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All <b>{list.length}</b></button>
      {STATUSES.filter(([k]) => counts[k]).map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} <b>{counts[k]}</b></button>)}
    </div>}
    {due.length > 0 && <section className="rc-card sc-due" aria-label="Due now"><h2>Due now</h2><ul>{due.map((s) => <li key={s.id}><b>{s.name}</b>: {s.next} <span className="rc-note">({s.due! < today() ? "was due " : "due "}{fmt(s.due)})</span> <button className="btn sm" onClick={() => setEdit(s)}>Update</button></li>)}</ul></section>}
    {edit ? <SchoolForm s={edit} onSave={save} onCancel={() => setEdit(null)} onDelete={list.some((x) => x.id === edit.id) ? () => { set(list.filter((x) => x.id !== edit.id)); setEdit(null); } : undefined} />
      : <p><button className="btn primary" onClick={() => setEdit(blank())}>Add a school</button></p>}
    {!list.length && !edit && <p className="rc-note">Start with 15 to 25 programs across levels: a few reaches, most good fits, a few safe bets. Then email the coaches (Emails to coaches writes them).</p>}
    <ul className="sc-list">{shown.map((s) => <li key={s.id} className={"sc-" + s.status}>
      <div className="sc-top"><b>{s.name}</b>{s.level && <span className="sc-lvl">{s.level}</span>}
        <select aria-label={`Where things stand with ${s.name}`} value={s.status} onChange={(e) => move(s, e.target.value as SchoolStatus)}>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {(s.coach || s.next) && <p className="sc-meta">{s.coach && <>Coach {s.coach}{s.email ? <> · <a href={"mailto:" + s.email}>{s.email}</a></> : null}</>}{s.coach && s.next ? <br /> : null}{s.next && <>Next: {s.next}{s.due ? ` (${fmt(s.due)})` : ""}</>}</p>}
      {s.note && <p className="sc-meta">{s.note}</p>}
      <div className="sc-acts"><a className="btn sm" href={emailHref(s)}>Write an email</a><button className="btn sm" onClick={() => setEdit(s)}>Edit</button></div>
    </li>)}</ul>
  </>;
}

function SchoolForm({ s, onSave, onCancel, onDelete }: { s: School; onSave: (s: School) => void; onCancel: () => void; onDelete?: () => void }) {
  const [f, setF] = useState(s);
  const t = (k: keyof School, label: string, ph = "", type = "text") => <label className="rg-f"><span>{label}</span><input type={type} value={(f[k] as string) || ""} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  return <form className="rc-card sc-form" onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
    <h2>{s.name ? s.name : "Add a school"}</h2>
    <div className="rg-form">
      {t("name", "School", "e.g. Fresno State")}
      <label className="rg-f"><span>Level</span><select value={f.level || ""} onChange={(e) => setF({ ...f, level: e.target.value || undefined })}><option value="">—</option>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></label>
      <label className="rg-f"><span>Where things stand</span><select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as SchoolStatus })}>{STATUSES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {t("coach", "Coach", "e.g. Coach Rivera")}
      {t("email", "Coach's email", "", "email")}
      {t("next", "Next step", "e.g. Send tournament schedule")}
      {t("due", "By when", "", "date")}
      <label className="rg-f wide"><span>Notes</span><textarea rows={2} value={f.note || ""} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Camp dates, what they said, majors they have" /></label>
    </div>
    <div className="row"><button className="btn primary" disabled={!f.name.trim()}>Save</button><button type="button" className="btn" onClick={onCancel}>Cancel</button>{onDelete && <button type="button" className="btn ghost" onClick={onDelete}>Remove</button>}</div>
  </form>;
}
