/** College eligibility: the athlete's core courses year by year, checked against NCAA Division I and II and the NAIA standard.
 *  Private to the athlete and kept with the account, like My schools. The rules are in eligRules.ts. */
import { useMemo, useState } from "react";
import { currentUser, updateMeta, userMeta } from "../cloud/client";
import { SUBJ_SHORT, BUCKET_LABEL, check, Course, fmt, Grade, naia, Naia, RULES, starter, Subj, SUBJECTS } from "./eligRules";

interface Saved { courses: Course[]; naia: Naia; planned: boolean }
const KEY = "bbr-eligibility";
const BLANK: Saved = { courses: [], naia: {}, planned: true };
function load(): Saved {
  const cloud = currentUser() ? (userMeta().athlete as any)?.eligibility : null;
  if (cloud && Array.isArray(cloud.courses)) return { ...BLANK, ...cloud };
  try { return { ...BLANK, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...BLANK }; }
}
let timer: any = 0;
function save(s: Saved) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window */ }
  if (currentUser()) { clearTimeout(timer); timer = setTimeout(() => updateMeta({ athlete: { ...(userMeta().athlete || {}), eligibility: s } as any }).catch(() => {}), 800); }
}
const newId = () => "k" + Math.random().toString(36).slice(2, 9);
const YEARS: Course["year"][] = [9, 10, 11, 12];
const GRADES: Grade[] = ["", "A", "B", "C", "D", "F"];
const num = (v: string) => { const n = parseFloat(v); return isNaN(n) ? undefined : n; };

export function EligibilityBody() {
  const [s, setS] = useState<Saved>(load);
  const set = (p: Partial<Saved>) => setS((x) => { const n = { ...x, ...p }; save(n); return n; });
  const setCourse = (id: string, p: Partial<Course>) => set({ courses: s.courses.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  const add = (year: Course["year"]) => set({ courses: [...s.courses, { id: newId(), name: "", subj: "eng", year, credit: 1, grade: "" }] });
  const d1 = useMemo(() => check(s.courses, RULES.d1, s.planned), [s.courses, s.planned]);
  const d2 = useMemo(() => check(s.courses, RULES.d2, s.planned), [s.courses, s.planned]);
  const na = naia(s.naia);
  const anyPlanned = s.courses.some((c) => c.grade === "");

  return <>
    <section className="rg-head"><h1>College eligibility</h1><p>Your core classes, year by year, checked against the NCAA Division I and II rules and the NAIA standard. Private to you and saved to your account.</p></section>
    {!s.courses.length ? <section className="rc-card el-start"><h2>Start your plan</h2>
      <p>Begin with a typical four-year plan and change it to match your school, or add your classes one at a time. Math counts from Algebra I up. "Other core" means a world language, philosophy or comparative religion.</p>
      <div className="row"><button className="btn primary" onClick={() => set({ courses: starter(newId) })}>Start with a typical plan</button><button className="btn" onClick={() => add(9)}>Add a class</button></div>
    </section> : <>
      <div className="el-status" aria-live="polite">
        {[d1, d2].map((r) => <section key={r.rule.name} className={"rc-card el-div " + (r.ok ? "is-ok" : "is-short")} aria-label={r.rule.name}>
          <h2>{r.rule.name}</h2>
          <p className="el-verdict">{r.ok ? (s.planned && anyPlanned ? "On track if you pass what's planned" : "Meets the course and GPA rules") : "Not there yet"}</p>
          <p className="el-nums"><b>{fmt(r.total)}</b> of 16 core credits · core GPA <b>{r.gpa == null ? "—" : r.gpa.toFixed(2)}</b> <small>(need {r.rule.gpa.toFixed(1)})</small></p>
          <ul className="el-bars">{r.fills.map((f) => <li key={f.bucket}><span>{BUCKET_LABEL[f.bucket]}</span><meter min={0} max={f.need} value={f.have} aria-label={`${BUCKET_LABEL[f.bucket]}: ${fmt(f.have)} of ${f.need}`} /><small>{fmt(f.have)}/{f.need}</small></li>)}</ul>
          {r.tenSeven && <p className={"el-ts " + (r.tenSeven.ok ? "ok" : "")}>10/7 rule: {fmt(Math.min(r.tenSeven.total, 10))} of 10 core credits before senior year, {fmt(Math.min(r.tenSeven.ems, 7))} of 7 in English, math or science{r.tenSeven.ok ? " ✓" : ""}</p>}
          {!r.ok && <ul className="el-short">{r.short.map((x) => <li key={x}>{x}</li>)}</ul>}
          {r.rule.tenSeven && !r.lab && <p className="rc-note">Division I wants one year of lab science if your school offers it. Tick "Lab" on a science class.</p>}
        </section>)}
        <section className={"rc-card el-div " + (na.ok ? "is-ok" : na.ok === false ? "is-short" : "")} aria-label="NAIA">
          <h2>NAIA</h2>
          <p className="el-verdict">{na.ok ? "Meets the freshman standard" : na.ok === false ? "Not there yet" : "Fill in your numbers below"}</p>
          <p className="rc-note">A 2.3 overall GPA on its own, or two of: a 2.0 GPA, the top half of your class, ACT 18 or SAT 970.</p>
          {na.met.length > 0 && <ul className="el-met">{na.met.map((x) => <li key={x}>✓ {x}</li>)}</ul>}
          <div className="rg-form el-naia">
            <label className="rg-f"><span>Overall high school GPA</span><input inputMode="decimal" value={s.naia.gpa ?? ""} placeholder="e.g. 3.2" onChange={(e) => set({ naia: { ...s.naia, gpa: num(e.target.value) } })} /></label>
            <label className="rg-f"><span>Top half of your class?</span><select value={s.naia.topHalf == null ? "" : s.naia.topHalf ? "y" : "n"} onChange={(e) => set({ naia: { ...s.naia, topHalf: e.target.value === "" ? undefined : e.target.value === "y" } })}><option value="">Don't know</option><option value="y">Yes</option><option value="n">No</option></select></label>
            <label className="rg-f"><span>ACT</span><input inputMode="numeric" value={s.naia.act ?? ""} onChange={(e) => set({ naia: { ...s.naia, act: num(e.target.value) } })} /></label>
            <label className="rg-f"><span>SAT</span><input inputMode="numeric" value={s.naia.sat ?? ""} onChange={(e) => set({ naia: { ...s.naia, sat: num(e.target.value) } })} /></label>
          </div>
        </section>
      </div>
      <label className="el-planned"><input type="checkbox" checked={s.planned} onChange={(e) => set({ planned: e.target.checked })} /> Count classes I haven't finished yet (no grade) as passed</label>
      {YEARS.map((y) => { const rows = s.courses.filter((c) => c.year === y); return <section key={y} className="rc-card el-year" aria-label={`Grade ${y}`}>
        <h2>Grade {y}{y === 12 ? <small> · after the 10/7 deadline</small> : null}</h2>
        {rows.length > 0 && <div className="el-rows">{rows.map((c, i) => { const who = c.name || `class ${i + 1}, grade ${y}`; return <div key={c.id} className="el-row">
          <input aria-label={`Class name (${who})`} value={c.name} placeholder="Class name" onChange={(e) => setCourse(c.id, { name: e.target.value })} />
          <select aria-label={`Subject for ${who}`} value={c.subj} onChange={(e) => setCourse(c.id, { subj: e.target.value as Subj, lab: e.target.value === "sci" ? c.lab : undefined })}>{SUBJECTS.map(([k]) => <option key={k} value={k}>{SUBJ_SHORT[k]}</option>)}</select>
          <select aria-label={`Credit for ${who}`} value={c.credit} onChange={(e) => setCourse(c.id, { credit: +e.target.value })}><option value={1}>Full year</option><option value={0.5}>Semester</option></select>
          <select aria-label={`Grade for ${who}`} value={c.grade} onChange={(e) => setCourse(c.id, { grade: e.target.value as Grade })}>{GRADES.map((g) => <option key={g} value={g}>{g || "No grade yet"}</option>)}</select>
          {c.subj === "sci" ? <label className="el-lab"><input type="checkbox" checked={!!c.lab} onChange={(e) => setCourse(c.id, { lab: e.target.checked || undefined })} /> Lab</label> : <span />}
          <button className="btn ghost sm" aria-label={`Remove ${who}`} onClick={() => set({ courses: s.courses.filter((x) => x.id !== c.id) })}>Remove</button>
        </div>; })}</div>}
        <button className="btn sm" onClick={() => add(y)}>Add a grade {y} class</button>
      </section>; })}
    </>}
    <section className="rc-card"><h2>Before you count on it</h2><ul className="rg-list">
      <li>Only classes on your high school's list of NCAA-approved core courses count. Your counselor can pull the list, or find it at the <a href="https://www.ncaa.org/eligibility-center" target="_blank" rel="noopener">NCAA Eligibility Center</a>.</li>
      <li>Division I locks in the 10 classes it needs for the 10/7 rule once senior year starts: they can't be retaken to raise a grade after that.</li>
      <li>All 16 core credits have to be finished within four years of starting 9th grade.</li>
      <li>NCAA Divisions I and II don't require ACT or SAT scores. The NAIA counts them as one of its three options.</li>
      <li>Register with the NCAA Eligibility Center (Divisions I and II) and <a href="https://play.mynaia.org" target="_blank" rel="noopener">PlayNAIA</a>. They make the real decision; this page helps you plan for it.</li>
    </ul></section>
  </>;
}
