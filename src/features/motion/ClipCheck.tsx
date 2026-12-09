/** Test the motion lab on a batch of clips: drop in any number of videos (pro film, club matches, beginners in a
 * backyard), say roughly what's in each, and the lab finds the reps, analyzes them, and writes one report.
 * Everything runs on this device; the report holds results and stick-figure points (no video, no faces), so it can be
 * sent to whoever is tuning the lab, who can re-run the analysis on exactly those points. */
import { useRef, useState } from "react";
import { readPoses, videoSource } from "../../motion/pose";
import { findReps, RepSpan } from "../../motion/reps";
import { analyze, Analysis, PoseFrame, Skill, SKILLS } from "../../motion/mechanics";
import { download } from "../../motion/export";

type Level = "" | "pro" | "college" | "club" | "beginner";
interface Clip { file: File; skill: Skill | "auto"; reps: string; level: Level; note: string }
interface RepOut { start: number; end: number; kind: RepSpan["kind"]; skill: Skill | null; ok: boolean; reason?: string; quality?: number; view?: string; hand?: string; jump?: number | null; score?: number | null;
  metrics: { id: string; status: string; value: number | null; text: string }[]; tried: { skill: Skill; ok: boolean; reason?: string }[]; frames: { t: number; k: (number | null)[] }[] }
export interface ClipOut { name: string; level: Level; note: string; expected: { skill: Skill | "auto"; reps: number | null }; duration: number; w: number; h: number; fps: number | null;
  seen: number; ms: number; error?: string; found: { start: number; end: number; at: number; kind: string }[]; reps: RepOut[] }

const r1 = (x: number) => Math.round(x * 10) / 10;
/** Stick-figure points, rounded: enough to re-run the analysis, small enough to send. */
const packFrames = (fr: PoseFrame[]) => fr.map((f) => ({ t: Math.round(f.t * 1000) / 1000, k: f.k.flatMap((p) => (p ? [r1(p[0]), r1(p[1]), Math.round((p[2] ?? 1) * 100) / 100] : [null, null, null])) }));
const loadVideo = (file: File, host: HTMLElement) => new Promise<HTMLVideoElement>((ok, bad) => {
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = URL.createObjectURL(file);
  v.style.cssText = "position:absolute;width:2px;height:2px;opacity:0;pointer-events:none"; host.appendChild(v);
  v.onloadeddata = () => ok(v); v.onerror = () => bad(new Error("this browser can't open that video"));
});
/** The skills to try on a rep when the clip says "auto": jumps are mostly attacks (or jump serves, blocks), swings serves. */
const guesses = (kind: RepSpan["kind"]): Skill[] => (kind === "jump" ? ["attack", "serve", "block", "jump"] : ["serve", "attack", "set", "pass"]);

async function checkClip(c: Clip, host: HTMLElement, onStep: (s: string, f: number) => void, stop: () => boolean): Promise<ClipOut> {
  const t0 = performance.now();
  const out: ClipOut = { name: c.file.name, level: c.level, note: c.note.trim(), expected: { skill: c.skill, reps: c.reps.trim() ? +c.reps : null }, duration: 0, w: 0, h: 0, fps: null, seen: 0, ms: 0, found: [], reps: [] };
  let v: HTMLVideoElement | null = null;
  try {
    v = await loadVideo(c.file, host);
    const src = await videoSource(v, 1, "full");
    Object.assign(out, { duration: r1(src.duration), w: src.w, h: src.h, fps: src.fps ? Math.round(src.fps) : null });
    const end = Math.min(src.duration, 180); // a long match film: the first three minutes
    const scan = await readPoses(src, { fps: 10, end, onProgress: (f) => onStep("finding the reps", f), stop });
    out.seen = Math.round((scan.filter((r) => r?.poses?.[0]?.some(Boolean)).length / Math.max(1, scan.length)) * 100) / 100;
    const found = findReps(scan.filter(Boolean).map((r) => ({ t: r.t, k: r.poses[0] || [] })));
    out.found = found.map((r) => ({ start: r1(r.start), end: r1(r.end), at: r1(r.at), kind: r.kind }));
    for (let i = 0; i < Math.min(found.length, 8) && !stop(); i++) {
      const rep = found[i], fps = Math.max(15, Math.min(src.fps || 30, 60));
      const raw = await readPoses(src, { fps, start: rep.start, end: rep.end, onProgress: (f) => onStep(`rep ${i + 1} of ${Math.min(found.length, 8)}`, f), stop });
      const fr: PoseFrame[] = raw.filter(Boolean).map((r) => ({ t: r.t, k: r.poses[0] || [], w: r.worlds?.[0] || undefined }));
      const tried: RepOut["tried"] = []; let best: Analysis | null = null;
      for (const sk of c.skill === "auto" ? guesses(rep.kind) : [c.skill]) {
        const an = analyze(fr, sk, {}); tried.push({ skill: sk, ok: an.ok, reason: an.reason });
        if (an.ok) { best = an; break; }
      }
      out.reps.push({ start: r1(rep.start), end: r1(rep.end), kind: rep.kind, skill: best?.skill ?? null, ok: !!best, reason: best ? undefined : tried[tried.length - 1]?.reason,
        quality: best?.quality, view: best?.view, hand: best?.hand, jump: best?.jump ?? null, score: best?.score ?? null,
        metrics: (best?.metrics || []).map((m) => ({ id: m.id, status: m.status, value: m.value == null ? null : Math.round(m.value * 100) / 100, text: m.text })), tried, frames: packFrames(fr) });
    }
  } catch (e: any) { out.error = String(e?.message || e).slice(0, 160); }
  if (v) { URL.revokeObjectURL(v.src); v.remove(); }
  out.ms = Math.round(performance.now() - t0);
  return out;
}

/** One line per clip, for the table and the report. */
export function verdict(o: ClipOut): { reps: string; ok: string; flag: string } {
  const n = o.found.length, good = o.reps.filter((r) => r.ok).length;
  const exp = o.expected.reps;
  const flag = o.error ? "couldn't read" : o.seen < 0.5 ? "body hard to see" : exp != null && n !== exp ? (n < exp ? `missed ${exp - n}` : `${n - exp} extra`) : o.reps.length && good < o.reps.length ? `${o.reps.length - good} failed` : "";
  return { reps: exp != null ? `${n} of ${exp}` : String(n), ok: o.reps.length ? `${good}/${o.reps.length}` : "–", flag };
}

export function ClipCheck() {
  const [clips, setClips] = useState<Clip[]>([]), [res, setRes] = useState<ClipOut[]>([]), [step, setStep] = useState(""), [running, setRunning] = useState(false);
  const host = useRef<HTMLDivElement>(null), stopRef = useRef(false);
  const set = (i: number, p: Partial<Clip>) => setClips((cs) => cs.map((c, j) => (j === i ? { ...c, ...p } : c)));
  const run = async () => {
    setRunning(true); setRes([]); stopRef.current = false; const all: ClipOut[] = [];
    for (let i = 0; i < clips.length && !stopRef.current; i++) {
      const o = await checkClip(clips[i], host.current!, (s, f) => setStep(`Clip ${i + 1} of ${clips.length}: ${s} ${Math.round(f * 100)}%`), () => stopRef.current);
      all.push(o); setRes([...all]);
    }
    setStep(""); setRunning(false);
  };
  const report = () => download(JSON.stringify({ kind: "floorcall-clip-check", v: 1, at: new Date().toISOString(), ua: navigator.userAgent, clips: res }), `floorcall-clip-check-${new Date().toISOString().slice(0, 10)}.json`, "application/json");
  return <section className="card cc" ref={host}>
    <h2>Test the lab on a batch of clips</h2>
    <p className="small muted">Add any clips you have: your own phone video, team film, or clips you have permission to use. Say roughly what's in each and how many reps, and the lab finds the reps, analyzes each one, and flags what it missed. It runs on this device; the report has the results and stick-figure points, never the video.</p>
    <label className="btn">Add clips<input type="file" accept="video/*" multiple hidden onChange={(e) => { const fs = [...(e.target.files || [])]; setClips((cs) => cs.concat(fs.map((file) => ({ file, skill: "auto" as const, reps: "", level: "" as Level, note: "" })))); e.target.value = ""; }} /></label>
    {clips.length > 0 && <div className="cc-list">{clips.map((c, i) => <div key={i} className="cc-row">
      <b className="cc-name" title={c.file.name}>{c.file.name}</b>
      <select className="input" aria-label={`What's in ${c.file.name}`} value={c.skill} onChange={(e) => set(i, { skill: e.target.value as Clip["skill"] })}><option value="auto">Skill: let it guess</option>{SKILLS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      <input className="input" inputMode="numeric" aria-label={`How many reps in ${c.file.name}`} placeholder="Reps in it" value={c.reps} onChange={(e) => set(i, { reps: e.target.value.replace(/\D/g, "") })} />
      <select className="input" aria-label={`Level in ${c.file.name}`} value={c.level} onChange={(e) => set(i, { level: e.target.value as Level })}><option value="">Level</option><option value="pro">Pro</option><option value="college">College</option><option value="club">Club or high school</option><option value="beginner">Beginner</option></select>
      <input className="input" aria-label={`Notes on ${c.file.name}`} placeholder="Notes (camera angle, anything odd)" value={c.note} onChange={(e) => set(i, { note: e.target.value })} />
      <button className="btn sm ghost" aria-label={`Remove ${c.file.name}`} disabled={running} onClick={() => setClips((cs) => cs.filter((_, j) => j !== i))}>Remove</button>
    </div>)}</div>}
    {clips.length > 0 && <div className="row">{running ? <button className="btn" onClick={() => { stopRef.current = true; }}>Stop</button> : <button className="btn primary" onClick={run}>Check {clips.length} clip{clips.length === 1 ? "" : "s"}</button>}{step && <span className="small muted" aria-live="polite">{step}</span>}</div>}
    {res.length > 0 && <>
      <div className="tbl"><table><thead><tr><th>Clip</th><th>Reps found</th><th>Analyzed</th><th>Body seen</th><th>Flag</th></tr></thead>
        <tbody>{res.map((o, i) => { const v = verdict(o); return <tr key={i}><td>{o.name}</td><td>{v.reps}</td><td>{v.ok}</td><td>{Math.round(o.seen * 100)}%</td><td>{v.flag || "looks right"}</td></tr>; })}</tbody></table></div>
      {!running && <div className="row"><button className="btn primary" onClick={report}>Download the report</button><span className="small muted">Send this file to get the lab tuned on your clips.</span></div>}
    </>}
  </section>;
}
