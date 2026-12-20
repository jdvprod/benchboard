/** Motion lab: film one rep and see the mechanics (like the pitching apps, for every volleyball skill), or film a
 * stretch of play from a tripod and see how far and fast a player moved and how often she jumped. Pose finding runs
 * on this device; only the numbers are saved to the player. */
import { ChangeEvent, PointerEvent as RPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { activePlayers, patch, player, playerName, team, todayISO, uid } from "../../data/store";
import type { MotionRep } from "../../data/model";
import { ballStats, trackBall } from "../../motion/ball";
import { analyze, Analysis, BONES, centerOfMass, Metric, feetInches, heightMeters, inches, lengthMeters, Mark, PoseFrame, Pt, Skill, SKILLS, View } from "../../motion/mechanics";
import { follow, homography, movement, MFrame, MoveStats } from "../../motion/movement";
import { takeHandoff } from "../../motion/handoff";
import { PoseSource, Quality, readPoses, testSource, videoSource } from "../../motion/pose";
import { G as GRAV, JumpCounter, SensorJump, synthSensor } from "../../motion/jumpSensor";
import { synthAttack } from "../../motion/synth";
import { anglesCsv, download, mot, trc } from "../../motion/export";
import { drillsFor } from "../../motion/drills";
import { fakeNet, LAB_MB, refineLab } from "../../motion/lab";
import { metricDiff, overlayer, packRep, type RepPose } from "../../motion/compare";
import { getRep, keepRep, keptIds } from "../../motion/repstore";
import { findReps, spread, type RepSpan } from "../../motion/reps";
import { connectPolar, connectPuck, connectWit } from "../../motion/ble";
import { TeamBoard } from "./TeamBoard";
import { CoachChat } from "./CoachChat";
import { fixMoments } from "../../motion/fixes";
import { bestBefore, skillRatings, weekStreak } from "../../motion/progress";
import { TeamSensors } from "./TeamSensors";
import { Card, Kpi, Seg } from "../../ui/kit";

type Mode = "technique" | "move" | "sensor" | "team";
type Strip = { id: string; label: string; t: number; img: string }[];
/** One rep of a session (a long clip with several reps), analyzed. */
interface SessionRep { n: number; span: RepSpan; fr: PoseFrame[]; an: Analysis; strip: Strip }
/** The best rep: the highest mechanics score, then the highest jump. */
const bestRep = (rs: SessionRep[]) => rs.reduce<SessionRep | null>((b, r) => (!b || (r.an.score ?? -1) > (b.an.score ?? -1) || ((r.an.score ?? -1) === (b.an.score ?? -1) && (r.an.jump ?? 0) > (b.an.jump ?? 0)) ? r : b), null);
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

/** The reps in a long clip: find them, then pick one (it becomes the part analyzed) or analyze every one. */
function RepFinder({ reps, scan, batch, trim, onFind, onPick, onAll, onStop }: { reps: RepSpan[] | null; scan: number | null; batch: [number, number] | null; trim: [number, number] | null; onFind: () => void; onPick: (r: RepSpan) => void; onAll: () => void; onStop: () => void }) {
  if (scan != null) return <div className="mo-busy" role="status"><div className="mo-bar"><i style={{ width: Math.round(scan * 100) + "%" }} /></div><span>Looking through the clip for reps… {Math.round(scan * 100)}%</span><button className="btn sm ghost" onClick={onStop}>Stop</button></div>;
  if (batch) return <p className="mo-reps-batch" role="status">Analyzing rep {batch[0]} of {batch[1]}…</p>;
  if (!reps) return <div className="mo-reps"><button className="btn" onClick={onFind}>Find the reps</button><span className="small muted">A hitting line or a serving drill in one clip? It finds every jump and swing.</span></div>;
  if (!reps.length) return <div className="mo-reps"><button className="btn ghost sm" onClick={onFind}>Look again</button></div>;
  return <div className="mo-reps">
    <div className="mo-reps-list" role="group" aria-label="Reps found">{reps.map((r, i) => { const on = !!trim && Math.abs(trim[0] - r.start) < 0.01 && Math.abs(trim[1] - r.end) < 0.01;
      return <button key={i} className="btn sm ghost" aria-pressed={on} onClick={() => onPick(r)} title={`${r.start.toFixed(1)}–${r.end.toFixed(1)} s`}>Rep {i + 1} <span className="muted">{clock(r.at)}{r.kind === "jump" ? "" : ", standing"}</span></button>; })}</div>
    <div className="row"><button className="btn primary" onClick={onAll}>Analyze all {reps.length}</button><span className="small muted">{reps.length} {reps.length === 1 ? "rep" : "reps"} found. Pick one to analyze just that one, or analyze them all and compare.</span></div>
  </div>;
}

/** A session: every rep in the clip side by side, the best one marked, and which parts of her technique hold steady
 * from rep to rep and which wander. Tap a rep to see it. */
function Session({ reps, cur, onShow, onSaveAll, saved, name, onClose }: { reps: SessionRep[]; cur: Analysis | null; onShow: (r: SessionRep) => void; onSaveAll?: () => void; saved: boolean; name: string; onClose: () => void }) {
  const best = bestRep(reps), jumps = reps.map((r) => r.an.jump).filter((j): j is number => j != null), scores = reps.map((r) => r.an.score).filter((x): x is number => x != null);
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  // steadiness, check by check: the spread across reps against the check's own size; grades that change rep to rep
  const ids = [...new Set(reps.flatMap((r) => r.an.metrics.filter((m) => m.value != null && m.status !== "info").map((m) => m.id)))];
  const rows = ids.flatMap((id) => {
    const ms = reps.map((r) => r.an.metrics.find((m) => m.id === id)).filter((m): m is Metric => !!m && m.value != null); if (ms.length < 2) return [];
    const sp = spread(ms.map((m) => m.value!)); if (!sp) return [];
    const lo = ms.reduce((a, m) => (m.value! < a.value! ? m : a)), hi = ms.reduce((a, m) => (m.value! > a.value! ? m : a));
    const grades = new Set(ms.map((m) => m.status)), good = ms.filter((m) => m.status === "good").length;
    return [{ id, label: ms[0].label, cv: sp.sd / Math.max(1e-6, Math.abs(sp.mean)), lo: lo.text, hi: hi.text, mixed: grades.size > 1, good, n: ms.length }];
  });
  const wander = rows.filter((r) => r.mixed).sort((a, b) => b.cv - a.cv).slice(0, 3), steady = rows.filter((r) => !r.mixed && r.good === r.n).sort((a, b) => a.cv - b.cv).slice(0, 3);
  const always = rows.filter((r) => !r.mixed && r.good === 0).slice(0, 3);
  const work = (a: Analysis) => a.metrics.filter((m) => m.status === "work").map((m) => m.label);
  return <section className="mo-session" aria-label="Session">
    <div className="mo-session-hd"><h3>Session: {reps.length} reps</h3><button className="linkish small" onClick={onClose}>Back to the reps</button></div>
    <p className="mo-session-sum">{scores.length > 0 && <span>Mechanics <b>{Math.round(avg(scores))}</b> average, best <b>{Math.max(...scores)}</b></span>}{jumps.length > 0 && <span>Jump <b>{inches(avg(jumps))} in</b> average, best <b>{inches(Math.max(...jumps))} in</b></span>}</p>
    <table className="mo-session-table"><thead><tr><th>Rep</th><th>Score</th>{jumps.length > 0 && <th>Jump</th>}<th>To work on</th></tr></thead>
      <tbody>{reps.map((r) => { const w = work(r.an); return <tr key={r.n} className={(r === best ? "best " : "") + (cur === r.an ? "on" : "")} onClick={() => onShow(r)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onShow(r); } }} aria-label={`Show rep ${r.n}`}>
        <td>{r.n}{r === best && <span className="mo-best">Best</span>}</td><td className="num">{r.an.score ?? "—"}</td>{jumps.length > 0 && <td className="num">{r.an.jump != null ? `${inches(r.an.jump)} in` : "—"}</td>}<td>{w.length ? w.slice(0, 2).join(", ") + (w.length > 2 ? ` +${w.length - 2}` : "") : "Nothing"}</td></tr>; })}</tbody></table>
    {(wander.length > 0 || steady.length > 0 || always.length > 0) && <div className="mo-session-grid">
      {wander.length > 0 && <div><h4>Comes and goes</h4><ul>{wander.map((r) => <li key={r.id}><b>{r.label}</b> <span className="muted">{/\d/.test(r.lo + r.hi) ? `${r.lo} to ${r.hi}, good` : "Good"} on {r.good} of {r.n}</span></li>)}</ul><p className="small muted">They can do these; the work is doing them every time.</p></div>}
      {always.length > 0 && <div><h4>Every rep</h4><ul>{always.map((r) => <li key={r.id}><b>{r.label}</b> <span className="muted">{r.lo === r.hi ? r.lo : `${r.lo} to ${r.hi}`}</span></li>)}</ul><p className="small muted">A habit, not a bad rep: the first thing to fix.</p></div>}
      {steady.length > 0 && <div><h4>Locked in</h4><ul>{steady.map((r) => <li key={r.id}><b>{r.label}</b> <span className="muted">{r.lo === r.hi ? r.lo : `${r.lo} to ${r.hi}`}</span></li>)}</ul></div>}
    </div>}
    {onSaveAll && <div className="row"><button className="btn" disabled={saved} onClick={onSaveAll}>{saved ? `Saved to ${name ? name + "'s" : "their"} history` : `Save all ${reps.length} to ${name ? name + "'s" : "their"} history`}</button></div>}
  </section>;
}
const TIPS: Record<Skill | "move", string> = {
  attack: "From the side, level with the hitter, about 6 m away. Whole body in frame from the approach to the landing, with room above their reach so the ball stays in the picture.",
  serve: "From the side of the server, whole body in frame, from the toss to the follow-through. Leave room above and in front so the toss and the first meter of the ball's flight are in the picture.",
  block: "From the side or from behind the blocker's antenna. Feet in frame for the takeoff and landing.",
  set: "From the side of the setter, whole body in frame, from before the ball arrives until it leaves the hands.",
  pass: "From the side of the passer, whole body in frame, from the serve contact until the pass is away.",
  jump: "Tripod at hip height, about 4 m away, whole body and the floor in frame. One jump, a drop jump off a 30 cm box, or 10 seconds of tuck jumps. Film from the front to see the knees.",
  move: "Tripod, high and behind the end line, with one whole half of the court in view. Any length of rally or drill.",
};

export function MotionPage() {
  const [mode, setMode] = useState<Mode>("technique");
  const [who, setWho] = useState(""), [skill, setSkill] = useState<Skill>("attack"), [view, setView] = useState<View | "auto">("auto");
  const handed = useRef(takeHandoff()), ownUrl = useRef(false); // a clip sent over from the film room stays the film room's
  const [url, setUrl] = useState<string | null>(handed.current?.src || null), [demo, setDemo] = useState(false);
  const [techTap, setTechTap] = useState<[number, number, number] | null>(null);
  const [busy, setBusy] = useState<number | null>(null), [err, setErr] = useState("");
  const [frames, setFrames] = useState<PoseFrame[] | null>(null), [mframes, setMframes] = useState<MFrame[] | null>(null);
  const [res, setRes] = useState<Analysis | null>(null), [mv, setMv] = useState<MoveStats | null>(null), [track, setTrack] = useState<((Pt | null)[] | null)[] | null>(null);
  const [dims, setDims] = useState<[number, number]>([16, 9]);
  const [corners, setCorners] = useState<[number, number][]>([]), [tap, setTap] = useState<[number, number] | null>(null), [tapT, setTapT] = useState(0);
  const [saved, setSaved] = useState(false), [savedId, setSavedId] = useState("");
  const [trim, setTrim] = useState<[number, number] | null>(handed.current ? [handed.current.start, handed.current.end] : null), [srcFps, setSrcFps] = useState<number | null>(null), [strip, setStrip] = useState<{ id: string; label: string; t: number; img: string }[]>([]);
  const vid = useRef<HTMLVideoElement>(null), stopRef = useRef(false);
  const ps = activePlayers(), p = player(who);

  const reset = () => { setTechTap(null); setTrim(null); setSrcFps(null); setStrip([]); setFrames(null); setMframes(null); setRes(null); setMv(null); setTrack(null); setErr(""); setCorners([]); setTap(null); setSaved(false); setSavedId(""); setReps(null); setSession(null); };
  const drop = (u: string | null) => { if (u && ownUrl.current) URL.revokeObjectURL(u); ownUrl.current = false; };
  useEffect(() => () => drop(url), [url]);
  const pick = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; drop(url); reset(); setDemo(false); const u = URL.createObjectURL(f); ownUrl.current = true; setUrl(u); };
  const [demoKind, setDemoKind] = useState("attack");
  const FRONT = ["front", "tuck", "drop", "hopL", "hopR", "block"], OWN = [...FRONT, "serve", "model", "line"];
  const tryDemo = (kind = "attack") => { drop(url); setUrl(null); reset(); setDemo(true); setDemoKind(kind); setDims(kind === "block" ? [2400, 1100] : FRONT.includes(kind) ? [1600, 1100] : mode === "move" ? [3200, 1100] : [3200, 1260]); if (mode === "technique") setSkill(kind === "front" || kind === "block" ? "block" : kind === "serve" ? "serve" : kind === "tuck" || kind === "drop" || kind.startsWith("hop") ? "jump" : kind === "model" || kind === "line" ? "attack" : skill === "pass" || skill === "set" ? skill : "attack"); };

  // tracking: MediaPipe alone (fast, or its heavier model), or lab grade: MediaPipe finds her, RTMPose reads the joints
  const [tracking, setTracking] = useState<"fast" | "accurate" | "lab">("lab"), [busyWhat, setBusyWhat] = useState<"" | "labload" | "lab">("");
  const quality: Quality = tracking === "fast" ? "full" : "heavy";
  const [ballOn, setBallOn] = useState(true), [busyBall, setBusyBall] = useState(false), [net, setNet] = useState("2.24");
  const source = async (num: number): Promise<PoseSource> => (demo ? testSource(mode === "move" ? "move" : OWN.includes(demoKind) ? demoKind : skill === "pass" ? "pass" : skill === "set" ? "set" : "attack", num) : videoSource(vid.current!, num, quality));
  const run = async (range?: [number, number]): Promise<{ fr: PoseFrame[]; an: Analysis; strip: Strip } | null> => {
    setErr(""); setBusy(0); stopRef.current = false; let out: { fr: PoseFrame[]; an: Analysis; strip: Strip } | null = null;
    try {
      const src = await source(mode === "move" || techTap ? 4 : 1); setDims([src.w, src.h]);
      const rg = range || trim, a = rg ? rg[0] : 0, b = rg ? rg[1] : src.duration, span = b - a;
      // technique: every frame the camera recorded (slow motion included), within a sensible frame budget
      const fps = mode === "move" ? 15 : Math.max(15, Math.min(src.fps || 30, 240, Math.floor(1500 / Math.max(0.5, span))));
      if (mode === "technique" && span > 20) { setErr("That clip is long. Tap Find the reps, or play it to just before the rep and tap Rep starts here, then to just after the landing and tap Rep ends here."); setBusy(null); return null; }
      const raw = await readPoses(src, { fps, start: a, end: b, focus: mode === "technique" && techTap ? techTap : undefined, onProgress: (f) => setBusy(f), stop: () => stopRef.current });
      if (mode === "technique") {
        // several people in view: follow the one that was tapped, from the moment she was tapped
        let fr: PoseFrame[];
        // with a tap, readPoses already followed her (cropping in on her every frame), so it's always the first pose
        fr = raw.map((r) => ({ t: r.t, k: r.poses[0] || [], w: r.worlds?.[0] || undefined }));
        // the video's own frame rate shows up as repeated frames when we sample faster than it was filmed
        const same = (x: (Pt | null)[], y: (Pt | null)[]) => x.length > 0 && x.every((q, j) => { const w = y[j]; return (!q && !w) || (!!q && !!w && Math.abs(q[0] - w[0]) < 0.5 && Math.abs(q[1] - w[1]) < 0.5); });
        let dup = 0; for (let i = 1; i < fr.length; i++) if (same(fr[i].k, fr[i - 1].k)) dup++;
        setSrcFps(Math.round((fps * (1 - dup / Math.max(1, fr.length - 1))) / 5) * 5);
        // lab grade: RTMPose re-reads her joints inside the box MediaPipe found, every frame
        let tracker: Analysis["tracker"] = { name: tracking === "fast" ? "MediaPipe (fast)" : "MediaPipe" };
        if (tracking === "lab" && src.grab) {
          try {
            setBusyWhat("labload"); setBusy(0);
            const r = await refineLab(fr, src.grab.bind(src), { net: demo && src.truth ? fakeNet(() => src.truth!()) : undefined, onLoad: (f) => setBusy(f), onProgress: (f) => { setBusyWhat("lab"); setBusy(f); }, stop: () => stopRef.current });
            fr = r.frames; tracker = { name: "RTMPose-m (lab grade)", conf: r.score };
          } catch (e: any) { tracker = { name: "MediaPipe", note: `Lab-grade tracking couldn't load on this device (${e?.message || "no connection"}), so standard tracking was used.` }; }
          setBusyWhat("");
        }
        const an = analyze(fr, skill, { heightM: heightMeters(p?.height), view, net: +net }); an.tracker = tracker;
        // the ball: followed through the clip for hits and serves, then turned into speed, angle and toss
        if (an.ok && ballOn && src.ball && (skill === "attack" || skill === "serve" || skill === "pass" || skill === "set")) {
          try {
            setBusyBall(true); setBusy(0);
            const tb = await trackBall(fr, src.ball.bind(src), { heightM: heightMeters(p?.height) || 1.7, w: src.w, h: src.h, onProgress: (f) => setBusy(f), stop: () => stopRef.current });
            let st = ballStats(tb, fr, an, !!heightMeters(p?.height));
            // a pass: the ball says when contact was; read the body again at that moment
            if ((skill === "pass" || skill === "set") && st.contact != null) { const again = analyze(fr, skill, { heightM: heightMeters(p?.height), view, net: +net, contactT: fr[st.contact].t }); if (again.ok) { Object.assign(an, again, { tracker }); st = ballStats(tb, fr, an, !!heightMeters(p?.height)); } }
            an.ball = { track: tb, contact: st.contact, speed: st.speed, angle: st.angle, toss: st.toss };
            an.metrics.push(...st.metrics);
          } catch { an.metrics.push({ id: "ball-seen", label: "Ball", value: null, text: "—", target: "", status: "info", cue: "The ball finder couldn't load on this device, so only the body was measured.", group: "Ball" }); }
        }
        setBusyBall(false); setFrames(fr); setRes(an);
        const st = an.ok ? await phaseStrip(fr, an, demo ? null : vid.current, [src.w, src.h]) : [];
        setStrip(st); out = { fr, an, strip: st };
      } else setMframes(raw);
    } catch (e: any) {
      setErr("Couldn't load the body tracking on this device" + (e?.message ? ` (${String(e.message).slice(0, 80)})` : "") + ". Try Chrome or Safari, on Wi-Fi the first time.");
    }
    setBusy(null); setBusyBall(false);
    return out;
  };
  // a long clip (a hitting line, a serving drill): a quick pass finds every rep, then each can be analyzed, or all of them
  const [reps, setReps] = useState<RepSpan[] | null>(null), [session, setSession] = useState<SessionRep[] | null>(null), [batch, setBatch] = useState<[number, number] | null>(null), [scan, setScan] = useState<number | null>(null);
  const findTheReps = async () => {
    setErr(""); setReps(null); setSession(null); setScan(0); stopRef.current = false;
    try {
      const src = demo ? await testSource(demoKind, 1) : await videoSource(vid.current!, 1, "full");
      const raw = await readPoses(src, { fps: 10, onProgress: (f) => setScan(f), stop: () => stopRef.current });
      const found = findReps(raw.map((r) => ({ t: r.t, k: r.poses[0] || [] })));
      setReps(found); if (!found.length) setErr("No reps found: no jumps and no hand over the head. Mark the rep by hand, or try a clip where they're in full view.");
    } catch (e: any) { setErr("Couldn't scan the clip on this device" + (e?.message ? ` (${String(e.message).slice(0, 80)})` : "") + "."); }
    setScan(null);
  };
  const pickRep = (r: RepSpan) => { setFrames(null); setRes(null); setStrip([]); setSaved(false); setSavedId(""); setTrim([r.start, r.end]); if (vid.current) vid.current.currentTime = r.at; };
  const showRep = (r: SessionRep) => { setFrames(r.fr); setRes(r.an); setStrip(r.strip); setTrim([r.span.start, r.span.end]); setSaved(false); setSavedId(""); };
  const analyzeAll = async () => {
    if (!reps?.length) return; const out: SessionRep[] = [];
    for (let i = 0; i < reps.length; i++) {
      setBatch([i + 1, reps.length]); setTrim([reps[i].start, reps[i].end]);
      const r = await run([reps[i].start, reps[i].end]); if (stopRef.current) break;
      if (r?.an.ok) out.push({ n: i + 1, span: reps[i], ...r });
    }
    setBatch(null); setSession(out);
    const best = bestRep(out); if (best) showRep(best);
  };
  const saveAll = () => {
    if (!p || !session) return;
    const add = session.map((r) => ({ rep: { id: uid("mo"), at: todayISO(), skill, ...(r.an.test ? { test: testKey(r.an) } : {}), score: r.an.score, jump: r.an.jump, m: Object.fromEntries(r.an.metrics.map((m) => [m.id, m.value])) } as MotionRep, r }));
    patch("players", p.id, { motion: [...add.map((x) => x.rep), ...(p.motion || [])].slice(0, 60) });
    for (const { rep: m, r } of add) void keepRep(packRep(m.id, m.at, r.fr, r.an));
    setSaved(true);
  };
  // movement: once the corners and the player are tapped, follow her and add it up
  useEffect(() => {
    if (mode !== "move" || !mframes || corners.length < 4 || !tap) return;
    const h = homography(corners, [[0, 0], [9, 0], [9, 9], [0, 9]]);
    if (!h) { setErr("Those corners don't make a court. Tap them again, going around the half."); setCorners([]); return; }
    let fi = 0; while (fi + 1 < mframes.length && mframes[fi + 1].t <= tapT) fi++;
    const tr = follow(mframes, tap, fi); setTrack(tr); setMv(movement(mframes, tr, h));
  }, [mframes, corners.length, tap]);

  const saveRep = () => {
    if (!p) return;
    const rep: MotionRep = mode === "technique" && res?.ok
      ? { id: uid("mo"), at: todayISO(), skill, ...(res.test ? { test: testKey(res) } : {}), score: res.score, jump: res.jump, m: Object.fromEntries(res.metrics.map((m) => [m.id, m.value])) }
      : { id: uid("mo"), at: todayISO(), skill: "move", score: null, jump: mv && mv.jumps.length ? Math.max(...mv.jumps.map((j) => j.height)) : null, m: {}, dist: mv?.distance, top: mv?.top, jumps: mv?.jumps.length };
    patch("players", p.id, { motion: [rep, ...(p.motion || [])].slice(0, 60) });
    // the pose stays on this device so a later rep can be laid over this one
    if (mode === "technique" && res?.ok && frames) void keepRep(packRep(rep.id, rep.at, frames, res));
    setSaved(true); setSavedId(rep.id);
  };
  const past = p && mode === "technique" && res?.ok ? (p.motion || []).filter((r) => r.id !== savedId && r.skill === skill && (!res.test || r.test === testKey(res))) : [];
  const prev = p && mode === "technique" ? (p.motion || []).find((r) => r.skill === skill && (!res?.test || r.test === testKey(res))) : null;

  return <div className="page motion">
    <div className="page-hd"><h1>Motion lab</h1><Seg value={mode} onChange={(v) => { setMode(v); reset(); }} options={[["technique", "Technique"], ["move", "Movement"], ["sensor", "Jump sensor"], ["team", "Team"]]} label="What to measure" /></div>
    {mode === "team" ? <TeamBoard /> : mode === "sensor" ? <SensorModes /> : <>
    <p className="muted mo-lead">{mode === "technique" ? "Film one rep on a phone and see it broken down like a pro lab would: the phases, the angles, the jump, and what to fix first." : "Film a rally or drill from a tripod and see how far a player moved, how fast, and how many times they jumped."} The video stays on this device; only the numbers are saved.</p>

    <div className="grid2 mo-grid">
      <Card title="1. The rep">
        <div className="stack">
          <label className="field"><span className="label">Player</span>
            <select className="input" value={who} onChange={(e) => { setWho(e.target.value); setSaved(false); }} aria-label="Player">
              <option value="">Anyone (don't save)</option>{ps.map((x) => <option key={x.id} value={x.id}>{playerName(x.id)}</option>)}
            </select></label>
          {mode === "technique" && <>
            <div><div className="label">Skill</div><Seg value={skill} onChange={(v) => { setSkill(v); if (frames) setRes(analyze(frames, v, { heightM: heightMeters(p?.height), view, net: +net })); }} options={SKILLS} label="Skill" /></div>
            {(skill === "attack" || skill === "serve" || skill === "pass" || skill === "set") && <label className="row mo-ballon"><input type="checkbox" checked={ballOn} onChange={(e) => setBallOn(e.target.checked)} /> <span>Track the ball too <span className="small muted">({skill === "pass" ? "pass angle and speed off the platform" : skill === "set" ? "set angle, front or back, and speed" : `speed off the hand, launch angle${skill === "serve" ? ", toss" : ""}`})</span></span></label>}
            <div><div className="label">Tracking</div><Seg value={tracking} onChange={setTracking} options={[["fast", "Fast"], ["accurate", "Accurate"], ["lab", "Lab grade"]]} label="Tracking" />
              {tracking === "lab" && <p className="small muted mo-labnote">RTMPose, the open model research labs use for markerless motion capture, reads every joint and both feet (heel and toes). The first time downloads {LAB_MB} MB, then it's kept on this device. Slower than Fast; best on a laptop.</p>}</div>
            {skill === "block" && <div><div className="label">Net</div><Seg value={net} onChange={(v) => { setNet(v); if (frames) setRes(analyze(frames, skill, { heightM: heightMeters(p?.height), view, net: +v })); }} options={[["2.24", "Women's 2.24 m"], ["2.43", "Men's 2.43 m"]]} label="Net height" /></div>}
            <div><div className="label">Camera</div><Seg value={view} onChange={(v) => { setView(v); if (frames) setRes(analyze(frames, skill, { heightM: heightMeters(p?.height), view: v, net: +net })); }} options={[["auto", "Auto"], ["side", "Side"], ["front", "Front"]]} label="Camera" />{res?.ok && <span className="small muted mo-viewnote">{res.viewAuto ? `Read as a ${res.view} view.` : `Set to the ${res.view} view.`} {res.view === "side" ? "Film one from the front to check the knees." : "Film one from the side to check bend and timing."}</span>}</div>
          </>}
          <p className="small muted mo-tip">{TIPS[mode === "move" ? "move" : skill]} {mode === "technique" ? "Slow motion (120 or 240 fps) makes the numbers sharper." : ""}</p>
          <div className="row">
            <label className="btn primary mo-file">Choose or film a video<input type="file" accept="video/*" onChange={pick} aria-label="Choose or film a video" /></label>
            <button className="btn" onClick={() => tryDemo()}>Try a sample rep</button>
            {mode === "technique" && skill === "attack" && <button className="btn ghost" onClick={() => tryDemo("model")} title="The sample hitter after fixing their arm swing: save the first sample, then try this one to see before and after">Sample spike, after practice</button>}
            {mode === "technique" && skill === "attack" && <button className="btn ghost" onClick={() => tryDemo("line")}>Sample hitting line, 4 swings</button>}
            {mode === "technique" && <button className="btn ghost" onClick={() => tryDemo("front")}>Sample landing, from the front</button>}
            {mode === "technique" && <button className="btn ghost" onClick={() => tryDemo("tuck")}>Sample tuck jumps</button>}
            {mode === "technique" && <button className="btn ghost" onClick={() => tryDemo("drop")}>Sample drop jump</button>}
            {mode === "technique" && skill === "block" && <button className="btn ghost" onClick={() => tryDemo("block")}>Sample block, from across the net</button>}
            {mode === "technique" && skill === "serve" && <button className="btn ghost" onClick={() => tryDemo("serve")}>Sample serve, with the ball</button>}
            {mode === "technique" && skill === "jump" && <button className="btn ghost" onClick={() => tryDemo("hopL")}>Sample left-leg jump</button>}
            {mode === "technique" && skill === "jump" && <button className="btn ghost" onClick={() => tryDemo("hopR")}>Sample right-leg jump</button>}
          </div>
          {p && !heightMeters(p.height) && mode === "technique" && <p className="small muted">Add {p.first ? p.first + "'s" : "their"} height on the Team page so speeds and reach are scaled to them.</p>}
        </div>
      </Card>

      <Card title={mode === "move" && (url || demo) && mframes && (corners.length < 4 || !tap) ? (corners.length < 4 ? `2. Tap the ${["left net corner", "right net corner", "right back corner", "left back corner"][corners.length]}` : "2. Tap the player") : "2. Watch it back"} className="mo-view">
        {!url && !demo ? <p className="empty">Choose a video, or try the sample rep to see how it works.</p> : <>
          <Viewer url={url} vid={vid} dims={dims} frames={mode === "technique" ? frames : null} mframes={mframes} track={track} res={res} trim={url && !frames && !mframes && busy == null ? { range: trim, set: setTrim } : undefined}
            onTap={mode === "move" && mframes && (corners.length < 4 || !tap) ? (x, y, at) => { if (corners.length < 4) setCorners([...corners, [x, y]]); else { setTapT(at); setTap([x, y]); } }
              : mode === "technique" && url && !frames && busy == null ? (x, y, at) => setTechTap([x, y, at]) : undefined} corners={corners} tapAt={mode === "move" ? tap : techTap ? [techTap[0], techTap[1]] : null} onDims={setDims} />
          {mode === "technique" && url && !frames && busy == null && <p className="small muted" style={{ margin: 0 }}>{techTap ? "Got them. Analyze when ready, or tap someone else." : "More than one player in view? Pause where they're easy to see and tap them."}{handed.current ? ` From the film: ${handed.current.label}.` : ""}</p>}
          {mode === "technique" && (url || demoKind === "line") && !session && (busy == null || batch) && <RepFinder reps={reps} scan={scan} batch={batch} trim={trim} onFind={findTheReps} onPick={pickRep} onAll={analyzeAll} onStop={() => { stopRef.current = true; }} />}
          {session && session.length > 0 && <Session reps={session} cur={res} onShow={showRep} onSaveAll={p ? saveAll : undefined} saved={saved} name={p?.first || ""} onClose={() => setSession(null)} />}
          {busy == null && !frames && !mframes && <button className="btn primary" onClick={() => run()}>{mode === "technique" ? "Analyze the rep" : "Find the players"}</button>}
          {busy != null && <div className="mo-busy" role="status"><div className="mo-bar"><i style={{ width: Math.round(busy * 100) + "%" }} /></div><span>{busyWhat === "labload" ? (busy === 0 ? "Loading lab-grade tracking…" : `Downloading the lab-grade model (once, ${LAB_MB} MB)… ${Math.round(busy * 100)}%`) : busyWhat === "lab" ? `Lab-grade tracking, frame by frame… ${Math.round(busy * 100)}%` : busyBall ? (busy === 0 ? "Loading the ball finder…" : `Following the ball… ${Math.round(busy * 100)}%`) : busy === 0 ? "Loading body tracking…" : `Finding the body, frame by frame… ${Math.round(busy * 100)}%`}</span><button className="btn sm ghost" onClick={() => { stopRef.current = true; }}>Stop</button></div>}
          {mode === "move" && mframes && corners.length > 0 && <button className="linkish small" onClick={() => { setCorners([]); setTap(null); setMv(null); setTrack(null); }}>Start the taps over</button>}
        </>}
        {err && <p className="banner warn" role="alert">{err}</p>}
      </Card>
    </div>

    {mode === "technique" && res && (res.ok ? <Results past={past} res={res} reach={lengthMeters(p?.profile?.reach, 1.6, 3.2)} prev={prev || null} canSave={!!p} saved={saved} onSave={saveRep} name={p?.first || ""} fps={srcFps} strip={strip} frames={frames} /> : <p className="banner warn" role="alert">{res.reason}</p>)}
    {mode === "technique" && busy == null && <CoachChat key={res?.ok ? "rep" + (frames?.length || 0) + res.skill : "none"} ctx={{ rep: res?.ok ? res : null, pos: p?.pos || undefined, level: team()?.level || undefined,
      past: (p?.motion || []).filter((r) => r.skill === (res?.ok ? res.skill : skill)).slice().reverse().map((r) => ({ at: r.at, score: r.score, jump: r.jump })), drills: res?.ok ? drillsFor(res.metrics).flatMap((d) => d.drills.slice(0, 2).map((x) => x.name)) : [] }} />}
    {mode === "move" && mv && (mv.ok ? <MoveResults mv={mv} canSave={!!p} saved={saved} onSave={saveRep} /> : <p className="banner warn" role="alert">{mv.reason}</p>)}
    </>}
    {mode !== "sensor" && mode !== "team" && p && (p.motion || []).length > 0 && <History reps={p.motion!} name={playerName(p.id)} />}
  </div>;
}

/** The video (or the sample athlete) with the skeleton drawn over it, a scrubber and the phase markers. */
function Viewer({ url, vid, dims, frames, mframes, track, res, onTap, corners, tapAt, onDims, trim }: {
  url: string | null; vid: { current: HTMLVideoElement | null }; dims: [number, number]; frames: PoseFrame[] | null; mframes: MFrame[] | null; track: ((Pt | null)[] | null)[] | null; res: Analysis | null;
  onTap?: (x: number, y: number, t: number) => void; corners: [number, number][]; tapAt: [number, number] | null; onDims: (d: [number, number]) => void;
  trim?: { range: [number, number] | null; set: (r: [number, number] | null) => void };
}) {
  const cv = useRef<HTMLCanvasElement>(null), [t, setT] = useState(0), [play, setPlay] = useState(false), [slow, setSlow] = useState(true), [ghost, setGhost] = useState(true), [showCom, setShowCom] = useState(true), [rec, setRec] = useState<number | null>(null);
  // the coach's own marks on the video: lines that measure, angles, freehand; drawn into the saved video too
  const [tool, setTool] = useState<"" | Ink["kind"]>(""), [inks, setInks] = useState<Ink[]>([]), [cur, setCur] = useState<Ink | null>(null);
  const [seq, setSeq] = useState<string | null>(null), [seqBusy, setSeqBusy] = useState(false), [voiceNote, setVoiceNote] = useState("");
  // marks, tools and the sequence shot belong to one clip
  useEffect(() => { setTool(""); setInks([]); setCur(null); setSeq(null); }, [frames, mframes, url]);
  const dur = frames?.length ? frames[frames.length - 1].t : mframes?.length ? mframes[mframes.length - 1].t : vid.current?.duration || 0;
  const near = <F extends { t: number }>(fs: F[] | null, x: number) => { if (!fs?.length) return -1; let lo = 0, hi = fs.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (fs[m].t < x) lo = m + 1; else hi = m; } return lo > 0 && Math.abs(fs[lo - 1].t - x) < Math.abs(fs[lo].t - x) ? lo - 1 : lo; };
  const hand = res?.hand === "L" ? [11, 13, 15] : [12, 14, 16];

  const draw = (at: number) => {
    const c = cv.current; if (!c) return; const x = c.getContext("2d"); if (!x) return;
    const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height);
    const k = Math.min(c.width / dims[0], c.height / dims[1]), ox = (c.width - dims[0] * k) / 2, oy = (c.height - dims[1] * k) / 2;
    x.setTransform(k, 0, 0, k, ox, oy);
    const lw = 3.2 * dpr / k;
    const skel = (pts: (Pt | null)[], main: boolean) => drawSkeleton(x, pts, main, hand, lw);
    if (frames) { const i = near(frames, at); if (i >= 0) {
      if (ghost && res?.ok && res.skill === "attack") { const gk = ghostAt(res, frames, i); if (gk) { x.save(); x.globalAlpha = 0.85; x.setLineDash([lw * 2.2, lw * 1.4]); drawSkeleton(x, gk, true, hand, lw * 0.8, MODEL_COLOR); x.restore(); } }
      // the pose between the two frames either side of now, so slow motion glides instead of stepping
      let i0 = 0; while (i0 + 1 < frames.length && frames[i0 + 1].t <= at) i0++;
      const i1 = Math.min(frames.length - 1, i0 + 1), f = i1 > i0 ? Math.max(0, Math.min(1, (at - frames[i0].t) / (frames[i1].t - frames[i0].t))) : 0;
      const pose = frames[i0].k.map((p, j) => { const q = frames[i1].k[j]; return p && q ? [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, Math.min(p[2] ?? 1, q[2] ?? 1)] as Pt : p || q; });
      // the hitting hand's path over the last third of a second, fading out behind it
      if (res?.ok && (res.skill === "attack" || res.skill === "serve")) {
        const wj = res.hand === "L" ? 15 : 16, hi = HI(); x.save(); x.lineCap = "round";
        let prev: Pt | null = null;
        for (let j = Math.max(0, i0 - 24); j <= i0; j++) { const w = frames[j].k[wj], age = (at - frames[j].t) / 0.35; if (!w || age > 1) { prev = w; continue; }
          if (prev) { x.globalAlpha = Math.max(0, 1 - age) * 0.9; x.strokeStyle = hi; x.lineWidth = lw * (0.4 + 1.6 * (1 - age)); x.beginPath(); x.moveTo(prev[0], prev[1]); x.lineTo(w[0], w[1]); x.stroke(); }
          prev = w; }
        x.restore();
      }
      if (res?.ok && res.view === "front") drawKnees(x, pose, lw);
      if (res?.ok && res.steps?.length) drawSteps(x, res, at, lw);
      if (res?.ok && res.ball) drawBall(x, res, frames, at, lw);
      if (res?.ok && res.skill === "block" && res.view === "front" && res.ground != null && res.scale) drawNet(x, res, res.net ?? 2.24, lw);
      // the body's center of mass and its path over the last second: the arc a jump really follows
      if (showCom && res?.ok && res.com) {
        x.save(); x.lineCap = "round";
        let prev: Pt | null = null;
        for (let j = Math.max(0, i0 - 90); j <= i0; j++) { const c = res.com[j], age = (at - frames[j].t) / 1; if (!c || age > 1) { prev = c; continue; }
          if (prev) { x.globalAlpha = Math.max(0, 1 - age) * 0.8; x.strokeStyle = COM_COLOR; x.lineWidth = lw * 0.9; x.beginPath(); x.moveTo(prev[0], prev[1]); x.lineTo(c[0], c[1]); x.stroke(); }
          prev = c; }
        x.globalAlpha = 1; const c = centerOfMass(pose);
        if (c) { const r = lw * 3.2; x.fillStyle = "#0A111D"; x.strokeStyle = COM_COLOR; x.lineWidth = lw * 0.9; x.beginPath(); x.arc(c[0], c[1], r, 0, 7); x.fill(); x.stroke();
          x.fillStyle = COM_COLOR; x.beginPath(); x.moveTo(c[0], c[1]); x.arc(c[0], c[1], r, -Math.PI / 2, 0); x.lineTo(c[0], c[1]); x.arc(c[0], c[1], r, Math.PI / 2, Math.PI); x.closePath(); x.fill(); }
        x.restore();
      }
      skel(pose, true); for (const m of res?.marks || []) if (Math.abs(m.i - i) <= 1 && !(res?.view === "front" && (m.pts[1] === 25 || m.pts[1] === 26))) drawAngle(x, frames[m.i].k, m, lw); } }
    if (mframes) { const i = near(mframes, at); if (i >= 0) { const me = track?.[i]; for (const k of mframes[i].poses) skel(k, k === me); } }
    // corner and player taps
    x.font = `700 ${14 * dpr / k}px sans-serif`;
    corners.forEach((p, i) => { x.fillStyle = HI(); x.beginPath(); x.arc(p[0], p[1], 7 * dpr / k, 0, 7); x.fill(); x.fillStyle = "#05060A"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(String(i + 1), p[0], p[1]); });
    if (corners.length === 4) { x.strokeStyle = "rgba(255,194,61,.8)"; x.lineWidth = 2 * dpr / k; x.beginPath(); corners.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); x.stroke(); }
    if (tapAt) { x.strokeStyle = "#34D399"; x.lineWidth = 3 * dpr / k; x.beginPath(); x.arc(tapAt[0], tapAt[1], 16 * dpr / k, 0, 7); x.stroke(); }
    for (const m of cur ? [...inks, cur] : inks) drawInk(x, m, lw, res?.ok ? res.scale : 0);
  };
  useEffect(() => { draw(t); });
  /** Records the rep with the tracking drawn on (at the viewer's speed) and downloads it, to send to the player. */
  const saveVideo = async (voice = false) => {
    const c = cv.current; if (!c || !frames?.length || typeof MediaRecorder === "undefined") return;
    // a voice-over: the coach talks through the rep as it plays, and her words go into the video
    let mic: MediaStream | null = null; setVoiceNote("");
    if (voice) { try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { setVoiceNote("The microphone wasn't allowed, so the video was saved without your voice."); } }
    const W0 = Math.min(1280, dims[0]), H0 = Math.round((W0 * dims[1]) / dims[0] / 2) * 2, out = document.createElement("canvas"); out.width = W0; out.height = H0;
    const ox = out.getContext("2d"); if (!ox) return;
    const mime = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
    const vs: MediaStream = (out as any).captureStream(30), stream = mic ? new MediaStream([...vs.getVideoTracks(), ...mic.getAudioTracks()]) : vs;
    const mr = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6e6 } : undefined), chunks: Blob[] = [];
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>((r) => { mr.onstop = () => r(); });
    setPlay(false); setRec(0);
    const rate = slow ? 0.25 : 1, t0 = frames[0].t, t1 = frames[frames.length - 1].t, v = url ? vid.current : null;
    const paint = (at: number) => {
      draw(at); ox.fillStyle = "#0A111D"; ox.fillRect(0, 0, W0, H0);
      if (v) ox.drawImage(v, 0, 0, W0, H0);
      ox.drawImage(c, 0, 0, W0, H0);
      ox.font = `700 ${Math.round(H0 / 36)}px Archivo, sans-serif`; ox.textAlign = "right"; ox.textBaseline = "bottom"; ox.fillStyle = "rgba(237,241,247,.75)"; ox.fillText("FloorCall motion lab", W0 - H0 / 40, H0 - H0 / 40);
    };
    if (v) { v.pause(); v.currentTime = t0; await new Promise((r) => setTimeout(r, 120)); v.playbackRate = rate; }
    paint(t0); mr.start(250);
    if (v) await v.play().catch(() => {});
    const start = performance.now();
    await new Promise<void>((resolve) => {
      const tick = () => {
        const at = v ? v.currentTime : t0 + ((performance.now() - start) / 1000) * rate;
        if (at >= t1 || (v && v.ended)) { paint(t1); resolve(); return; }
        paint(at); setT(at); setRec((at - t0) / (t1 - t0 || 1)); requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    v?.pause(); await new Promise((r) => setTimeout(r, voice ? 900 : 300)); mr.stop(); await stopped; mic?.getTracks().forEach((tr) => tr.stop());
    const blob = new Blob(chunks, { type: mime.split(";")[0] || "video/webm" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `floorcall-rep.${mime.includes("mp4") ? "mp4" : "webm"}`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); setRec(null);
  };
  useEffect(() => {
    if (!play) return; let raf = 0, last = performance.now();
    const v = vid.current;
    if (url && v) { v.playbackRate = slow ? 0.25 : 1; v.play().catch(() => {}); }
    const tick = (now: number) => {
      if (url && v) setT(v.currentTime); else setT((x) => { const nx = x + ((now - last) / 1000) * (slow ? 0.25 : 1); return nx > dur ? 0 : nx; });
      last = now; raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); v?.pause(); };
  }, [play, slow]);
  const seekTo = (x: number) => { setT(x); if (url && vid.current) vid.current.currentTime = x; };
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { // "Fix first" items jump the video to the moment they show
    const on = (e: Event) => { const x = (e as CustomEvent<number>).detail; if (!Number.isFinite(x)) return; setPlay(false); seekTo(x); box.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
    window.addEventListener("mo-seek", on); return () => window.removeEventListener("mo-seek", on);
  });
  const step = (d: number) => { setPlay(false); const fs: { t: number }[] | null = frames || mframes; if (fs?.length) { const i = Math.max(0, Math.min(fs.length - 1, near(fs, t) + d)); seekTo(fs[i].t); } };
  /** Where a pointer is, in the video's own pixels. */
  const toVid = (e: { clientX: number; clientY: number }): [number, number] | null => {
    if (!cv.current) return null; const r = cv.current.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const k = Math.min((r.width * dpr) / dims[0], (r.height * dpr) / dims[1]), ox = (r.width * dpr - dims[0] * k) / 2, oy = (r.height * dpr - dims[1] * k) / 2;
    return [((e.clientX - r.left) * dpr - ox) / k, ((e.clientY - r.top) * dpr - oy) / k];
  };
  const tapIt = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (tool && !onTap) return inkDown(e);
    const p = toVid(e); if (!onTap || !p) return; onTap(p[0], p[1], t);
  };
  // lines and the pen follow a drag; an angle takes three taps (one end, the corner, the other end), so it works by touch
  const inkDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    const p = toVid(e); if (!p || !tool) return; setPlay(false);
    if (tool === "angle") {
      if (!cur) setCur({ kind: "angle", pts: [p, p] });
      else if (cur.pts.length === 2) setCur({ kind: "angle", pts: [cur.pts[0], p, p] });
      else { setInks([...inks, { kind: "angle", pts: [cur.pts[0], cur.pts[1], p] }]); setCur(null); }
      return;
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setCur({ kind: tool, pts: tool === "pen" ? [p] : [p, p] });
  };
  const inkMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!cur) return; const p = toVid(e); if (!p) return;
    if (cur.kind === "pen") { if (!(e.buttons & 1)) return; const l = cur.pts[cur.pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 2) setCur({ ...cur, pts: [...cur.pts, p] }); }
    else setCur({ ...cur, pts: [...cur.pts.slice(0, -1), p] });
  };
  const inkUp = () => {
    if (!cur || cur.kind === "angle") return;
    const a = cur.pts[0], b = cur.pts[cur.pts.length - 1];
    if (cur.pts.length > 2 || Math.hypot(b[0] - a[0], b[1] - a[1]) > 4) setInks([...inks, cur]);
    setCur(null);
  };
  /** The rep in one picture: her at each phase, side by side, every panel cut from the same height band so the jump
   * shows as a rise across the strip, the skeleton drawn on each. Works from a handheld phone (no background to
   * subtract). With no video (the sample), the skeletons alone. */
  const sequenceShot = async () => {
    if (!frames?.length || seqBusy) return; setSeqBusy(true); setPlay(false);
    const v = url ? vid.current : null, was = v?.currentTime ?? 0;
    try {
      const t0 = frames[0].t, t1 = frames[frames.length - 1].t;
      let ts = res?.ok ? res.phases.map((p) => p.t).sort((a, b) => a - b) : [];
      if (ts.length < 4) ts = Array.from({ length: 6 }, (_, i) => t0 + ((t1 - t0) * (i + 0.5)) / 6);
      ts = ts.filter((x, i) => i === 0 || x - ts[i - 1] > 0.04).slice(0, 8);
      const idx = ts.map((x) => near(frames, x)).filter((i) => i >= 0);
      const label = (i: number) => (res?.ok ? res.phases.find((p) => p.i === i)?.label : "") || `${frames[i].t.toFixed(2)} s`;
      // one height band for all panels (highest reach to the floor), each panel centered on her hips then
      let top = Infinity, bot = -Infinity, wide = 0;
      const cx = idx.map((i) => { const ps = frames[i].k.filter((p): p is Pt => !!p && (p[2] ?? 1) >= 0.3); if (!ps.length) return dims[0] / 2;
        const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]); top = Math.min(top, ...ys); bot = Math.max(bot, ...ys); wide = Math.max(wide, Math.max(...xs) - Math.min(...xs));
        const h = [frames[i].k[23], frames[i].k[24]].filter((p): p is Pt => !!p); return h.length ? h.reduce((a, p) => a + p[0], 0) / h.length : (Math.min(...xs) + Math.max(...xs)) / 2; });
      if (!Number.isFinite(top)) return;
      const tall = bot - top, padY = tall * 0.08; top = Math.max(0, top - padY); bot = Math.min(dims[1], bot + padY * 0.6);
      const bandH = bot - top, panW = Math.min(dims[0], Math.max(wide * 1.45, bandH * 0.45));
      const k = Math.min(1, 1800 / (panW * idx.length), 900 / bandH), PW = Math.round(panW * k), PH = Math.round(bandH * k), cap = 34, gap = 4;
      const out = document.createElement("canvas"); out.width = PW * idx.length + gap * (idx.length - 1); out.height = PH + cap; const o = out.getContext("2d"); if (!o) return;
      o.fillStyle = "#0A111D"; o.fillRect(0, 0, out.width, out.height);
      const seek = (x: number) => new Promise<void>((r) => { if (!v) return r(); let done = false; const on = () => { if (done) return; done = true; v.removeEventListener("seeked", on); r(); }; v.addEventListener("seeked", on); v.currentTime = x; setTimeout(on, 1500); });
      for (let n = 0; n < idx.length; n++) {
        const i = idx[n], sx = Math.max(0, Math.min(dims[0] - panW, cx[n] - panW / 2)), X = n * (PW + gap);
        o.save(); o.beginPath(); o.rect(X, 0, PW, PH); o.clip();
        if (v) { await seek(frames[i].t); o.drawImage(v, sx, top, panW, bandH, X, 0, PW, PH); }
        else if (res?.ok && res.ground != null) { o.strokeStyle = "rgba(237,241,247,.22)"; o.lineWidth = 2; o.beginPath(); o.moveTo(X, (res.ground - top) * k); o.lineTo(X + PW, (res.ground - top) * k); o.stroke(); }
        o.setTransform(k, 0, 0, k, X - sx * k, -top * k); drawSkeleton(o, frames[i].k, true, hand, 2.4 / k); o.restore();
        o.font = "700 15px Archivo, sans-serif"; o.textAlign = "center"; o.textBaseline = "middle"; o.fillStyle = "#EDF1F7"; o.fillText(label(i), X + PW / 2, PH + cap / 2, PW - 8);
      }
      o.font = "700 12px Archivo, sans-serif"; o.textAlign = "right"; o.textBaseline = "top"; o.fillStyle = "rgba(237,241,247,.7)"; o.fillText("FloorCall motion lab", out.width - 8, 8);
      setSeq(out.toDataURL("image/png"));
    } finally { if (v) v.currentTime = was; setSeqBusy(false); }
  };
  return <div className="mo-viewer" ref={box}>
    <div className="mo-stage" style={{ aspectRatio: `${dims[0]} / ${dims[1]}` }}>
      {url && <video ref={vid} src={url} playsInline muted preload="auto" onLoadedMetadata={(e) => onDims([e.currentTarget.videoWidth || 16, e.currentTarget.videoHeight || 9])} onEnded={() => setPlay(false)} />}
      <canvas ref={cv} onPointerDown={tapIt} onPointerMove={tool ? inkMove : undefined} onPointerUp={tool ? inkUp : undefined} className={onTap || tool ? "tapping" : ""} aria-label={tool ? "Draw on the video" : onTap ? "Tap on the video" : "Body tracking"} />
    </div>
    {(frames || mframes || trim) && <>
      <div className="mo-scrub">
        <button className="btn sm" onClick={() => setPlay(!play)} aria-label={play ? "Pause" : "Play"}>{play ? "Pause" : "Play"}</button>
        <button className="btn sm ghost" onClick={() => step(-1)} aria-label="Back one frame">‹</button>
        <input type="range" min={0} max={dur || 1} step={0.001} value={t} onChange={(e) => { setPlay(false); seekTo(+e.target.value); }} aria-label="Time" />
        <button className="btn sm ghost" onClick={() => step(1)} aria-label="Forward one frame">›</button>
        <button className="btn sm ghost" aria-pressed={slow} onClick={() => setSlow(!slow)}>Slow</button>
        {res?.ok && res.skill === "attack" && <button className="btn sm ghost" aria-pressed={ghost} onClick={() => setGhost(!ghost)} title="The model swing, lined up with theirs, drawn dashed in green">Model</button>}
        {res?.ok && res.com && <button className="btn sm ghost" aria-pressed={showCom} onClick={() => setShowCom(!showCom)} title="Their center of mass (from a 14-segment body model) and the path it follows">Body center</button>}
        {res?.ok && frames && <button className="btn sm ghost" disabled={rec != null} onClick={() => saveVideo()} title="A video of the rep with the tracking drawn on, to send to the player">{rec != null ? `Recording… ${Math.round(rec * 100)}%` : "Save video"}</button>}
      </div>
      {res?.ok && frames && <div className="mo-tools" role="group" aria-label="Draw and measure">
        {([["line", "Measure"], ["angle", "Angle"], ["pen", "Pen"]] as const).map(([k2, lb]) => <button key={k2} className="btn sm ghost" aria-pressed={tool === k2} onClick={() => { setCur(null); setTool(tool === k2 ? "" : k2); }}>{lb}</button>)}
        <button className="btn sm ghost" disabled={!inks.length} onClick={() => setInks(inks.slice(0, -1))}>Undo</button>
        <button className="btn sm ghost" disabled={!inks.length} onClick={() => setInks([])}>Clear</button>
        <span className="mo-tsep" aria-hidden="true" />
        <button className="btn sm ghost" disabled={seqBusy} onClick={() => sequenceShot()} title="The whole rep in one picture: the player at each phase, side by side">{seqBusy ? "Building…" : "Sequence shot"}</button>
        <button className="btn sm ghost" disabled={rec != null} onClick={() => saveVideo(true)} title="Plays the rep while you talk through it; your voice goes into the saved video">Save with my voice</button>
        <span className="small muted mo-toolhint">{tool === "line" ? "Drag along anything to measure it." : tool === "angle" ? (cur?.pts.length === 3 ? "Now tap the other end." : cur ? "Tap the corner." : "Tap one end, then the corner, then the other end.") : tool === "pen" ? "Draw on the frame." : voiceNote || (rec != null && inks.length ? "Your marks are in the video." : "")}</span>
      </div>}
      {inks.length > 0 && <ul className="mo-inks small" aria-label="Your measurements">{inks.map((m, i) => m.kind === "pen" ? null : <li key={i}>{inkText(m, res?.ok ? res.scale : 0)}</li>)}</ul>}
      {seq && <figure className="mo-seq"><img src={seq} alt="The rep in one picture, phase by phase" /><figcaption className="small muted">The whole rep in one picture, phase by phase, every panel at the same scale. <a href={seq} download="floorcall-sequence.png">Download</a> · <button className="linkish small" onClick={() => setSeq(null)}>Close</button></figcaption></figure>}
      {trim && <div className="mo-trim">
        <button className="btn sm" onClick={() => trim.set([t, Math.max(t + 0.5, trim.range?.[1] ?? dur)])}>Rep starts here</button>
        <button className="btn sm" onClick={() => trim.set([Math.min(trim.range?.[0] ?? 0, Math.max(0, t - 0.5)), t])}>Rep ends here</button>
        <span className="small muted">{trim.range ? `Analyzing ${trim.range[0].toFixed(1)}–${trim.range[1].toFixed(1)} s` : "Long clip? Mark where the rep starts and ends."}</span>
        {trim.range && <button className="linkish small" onClick={() => trim.set(null)}>Use the whole clip</button>}
      </div>}
      {res?.ok && <>
        <div className="mo-ticks" aria-hidden="true">{res.phases.map((ph) => <i key={ph.id} style={{ left: `${(100 * ph.t) / (dur || 1)}%` }} />)}</div>
        <div className="mo-phases" role="group" aria-label="Jump to a phase">{res.phases.map((ph) => <button key={ph.id} className="mo-ph" aria-pressed={Math.abs(ph.t - t) < 0.02} onClick={() => { setPlay(false); seekTo(ph.t); }}>{ph.label}</button>)}</div>
      </>}
      {res?.ok && res.series && <JointCharts res={res} t={t} onSeek={(x) => { setPlay(false); seekTo(x); }} />}
    </>}
  </div>;
}

/** Chart colors, checked for color-blind separation and contrast on the dark court surface (trunk, upper arm, elbow, hand). */
const SEQ_COLORS = ["#4C9AFF", "#E8762A", "#B57BFF", "#26A880"], COM_COLOR = SEQ_COLORS[2];

/** Frame-by-frame graphs under the video, like a lab's: joint angles in one, heights in the other (different units,
 * so two charts, never two scales on one). Phases are marked; the line under the playhead shows the value now. */
function JointCharts({ res, t, onSeek }: { res: Analysis; t: number; onSeek: (t: number) => void }) {
  const s = res.series!, T = s.t, t0 = T[0], t1 = T[T.length - 1], W = 640, H = 132, P = { l: 40, r: 12, t: 10, b: 20 };
  let i = 0; while (i + 1 < T.length && T[i + 1] <= t) i++;
  const chart = (title: string, unit: string, lines: { name: string; color: string; v: (number | null)[]; fmt: (x: number) => string }[]) => {
    const all = lines.flatMap((l) => l.v).filter((x): x is number => x != null);
    if (!all.length) return null;
    let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
    const X = (x: number) => P.l + ((x - t0) / (t1 - t0 || 1)) * (W - P.l - P.r), Y = (y: number) => P.t + (1 - (y - lo) / (hi - lo)) * (H - P.t - P.b);
    const path = (v: (number | null)[]) => { let d = "", pen = false; v.forEach((y, k) => { if (y == null) { pen = false; return; } d += `${pen ? "L" : "M"}${X(T[k]).toFixed(1)} ${Y(y).toFixed(1)}`; pen = true; }); return d; };
    const ticks = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15];
    return <figure className="jc">
      <figcaption><b>{title}</b>{lines.map((l) => <span key={l.name} className="jc-key"><i style={{ background: l.color }} />{l.name} <b>{l.v[i] != null ? l.fmt(l.v[i]!) : "—"}</b></span>)}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title} through the rep`} onClick={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * W; onSeek(t0 + ((x - P.l) / (W - P.l - P.r)) * (t1 - t0)); }}>
        {ticks.map((y, k) => <g key={k}><line x1={P.l} x2={W - P.r} y1={Y(y)} y2={Y(y)} className="jc-grid" /><text x={P.l - 6} y={Y(y) + 4} className="jc-ax" textAnchor="end">{unit === "°" ? Math.round(y) + "°" : (y * 3.281).toFixed(1) + "′"}</text></g>)}
        {(() => { // labels go on in order of importance, two rows, and one that would overlap is left as a bare tick
          const rank = ["contact", "takeoff", "landing", "plant", "load", "peak", "draw", "snap"], rows: number[][] = [[], []], rowOf = new Map<string, number>();
          for (const p of [...res.phases].sort((a, b) => (rank.indexOf(a.id) + 99) % 99 - (rank.indexOf(b.id) + 99) % 99)) { const x = X(p.t), r = rows.findIndex((xs) => xs.every((o) => Math.abs(o - x) >= 74)); rowOf.set(p.id, r); if (r >= 0) rows[r].push(x); }
          return res.phases.map((p) => { const x = X(p.t), row = rowOf.get(p.id) ?? -1;
          return <g key={p.id}><line x1={x} x2={x} y1={P.t} y2={H - P.b} className="jc-phase" />{row >= 0 && <text x={x + 3} y={row ? P.t + 10 : H - 6} className="jc-ax">{p.label}</text>}</g>; }); })()}
        {lines.map((l) => <path key={l.name} d={path(l.v)} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" />)}
        <line x1={X(t)} x2={X(t)} y1={P.t - 4} y2={H - P.b} className="jc-now" />
        {lines.map((l) => (l.v[i] != null ? <circle key={l.name} cx={X(T[i])} cy={Y(l.v[i]!)} r={4} fill={l.color} stroke="var(--surface)" strokeWidth={2} /> : null))}
      </svg>
    </figure>;
  };
  const deg = (x: number) => Math.round(x) + "°", m = (x: number) => (x * 3.281).toFixed(1) + " ft";
  return <div className="jcs">
    {chart("Joint angles", "°", [{ name: "Knee", color: SEQ_COLORS[0], v: s.knee, fmt: deg }, ...(res.skill === "jump" ? [] : [{ name: res.skill === "pass" ? "Elbow" : "Hitting elbow", color: SEQ_COLORS[1], v: s.elbow, fmt: deg }])])}
    {chart("Height off the floor", "m", [s.com && s.com.some((v) => v != null) ? { name: "Body center", color: COM_COLOR, v: s.com, fmt: m } : { name: "Hips", color: SEQ_COLORS[0], v: s.hip, fmt: m }, { name: "Hand", color: SEQ_COLORS[1], v: s.hand, fmt: m }])}
  </div>;
}

/** A picture of each phase: the video frame (when there is one) with the skeleton and the measured angles on it. */
async function phaseStrip(fr: PoseFrame[], an: Analysis, v: HTMLVideoElement | null, dims: [number, number], model = false) {
  const out: { id: string; label: string; t: number; img: string }[] = [];
  const hand = an.hand === "L" ? [11, 13, 15] : [12, 14, 16];
  for (const ph of an.phases) {
    const c = document.createElement("canvas"); c.width = 300; c.height = 400; const x = c.getContext("2d"); if (!x) break;
    x.fillStyle = "#0A111D"; x.fillRect(0, 0, c.width, c.height);
    // frame the player: crop around her body so small players still read
    const k = fr[ph.i].k.filter((p): p is Pt => !!p && (p[2] ?? 1) >= 0.3);
    if (!k.length) continue;
    let x0 = Math.min(...k.map((p) => p[0])), x1 = Math.max(...k.map((p) => p[0])), y0 = Math.min(...k.map((p) => p[1])), y1 = Math.max(...k.map((p) => p[1]));
    const pad = Math.max(x1 - x0, y1 - y0) * 0.35; x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
    const sc = Math.min(c.width / (x1 - x0), c.height / (y1 - y0)), ox = (c.width - (x1 - x0) * sc) / 2 - x0 * sc, oy = (c.height - (y1 - y0) * sc) / 2 - y0 * sc;
    if (v) { await new Promise<void>((r) => { const on = () => { v.removeEventListener("seeked", on); r(); }; v.addEventListener("seeked", on); v.currentTime = ph.t; }); x.drawImage(v, ox, oy, dims[0] * sc, dims[1] * sc); }
    x.setTransform(sc, 0, 0, sc, ox, oy);
    const lw = 3 / sc;
    drawSkeleton(x, fr[ph.i].k, true, hand, lw, model ? MODEL_COLOR : undefined);
    for (const m of an.marks || []) if (m.phase === ph.id) drawAngle(x, fr[m.i].k, m, lw, model ? MODEL_COLOR : undefined);
    try { out.push({ id: ph.id, label: ph.label, t: ph.t, img: c.toDataURL("image/jpeg", 0.82) }); } catch { /* a tainted frame can't be saved */ }
  }
  if (v) v.currentTime = 0;
  return out;
}

/** Bones over the video: ours in blue with the hitting arm in yellow, other players faint. lw is the line width in video pixels. */
const HI = () => getComputedStyle(document.documentElement).getPropertyValue("--hi").trim() || "#7DB4FF";
function drawSkeleton(x: CanvasRenderingContext2D, pts: (Pt | null)[], main: boolean, hand: number[], lw: number, color?: string) {
  const hi = color || HI();
  x.lineCap = "round"; x.lineJoin = "round";
  for (const [a, b] of BONES) {
    const p = pts[a], q = pts[b]; if (!p || !q || (p[2] ?? 1) < 0.3 || (q[2] ?? 1) < 0.3) continue;
    const hot = main && hand.includes(a) && hand.includes(b);
    x.strokeStyle = "rgba(0,0,0,.55)"; x.lineWidth = (main ? lw * (hot ? 1.3 : 1) : lw * 0.6) + lw * 0.8;
    x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke();
    x.strokeStyle = main ? (hot || color ? hi : "#E8EEF6") : "rgba(255,255,255,.35)"; x.shadowColor = hi; x.shadowBlur = main ? lw * 4 : 0; x.lineWidth = main ? lw * (hot ? 1.3 : 1) : lw * 0.6;
    x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke();
  }
  x.shadowBlur = 0;
  if (main) for (const j of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) { const p = pts[j]; if (!p || (p[2] ?? 1) < 0.3) continue; x.fillStyle = "#fff"; x.beginPath(); x.arc(p[0], p[1], lw * 0.9, 0, 7); x.fill(); }
}
/** Front view: each leg's hip-knee-ankle line, red with the angle when the knee caves inside it. */
/** The top of the net, from the floor line and the scale, so the fingertips can be seen clearing it (or not). */
function drawNet(x: CanvasRenderingContext2D, res: Analysis, net: number, lw: number) {
  const y = res.ground! - (net - 0.03) / res.scale, w = x.canvas.width / (x.getTransform().a || 1), x0 = -(x.getTransform().e || 0) / (x.getTransform().a || 1);
  x.save(); x.strokeStyle = "rgba(237,241,247,.55)"; x.lineWidth = lw * 0.8; x.setLineDash([lw * 3, lw * 2.5]);
  x.beginPath(); x.moveTo(x0, y); x.lineTo(x0 + w, y); x.stroke(); x.setLineDash([]);
  x.font = `700 ${Math.round(lw * 6)}px Archivo, sans-serif`; x.fillStyle = "rgba(237,241,247,.8)"; x.textBaseline = "bottom"; x.fillText(`Top of the net · ${net.toFixed(2)} m`, x0 + lw * 6, y - lw * 2);
  x.restore();
}

/** The ball: where it is now, a fading trail of where it's been, and its speed once it leaves the hand. */
function drawBall(x: CanvasRenderingContext2D, res: Analysis, frames: PoseFrame[], at: number, lw: number) {
  const b = res.ball!, tr = b.track;
  let i0 = 0; while (i0 + 1 < frames.length && frames[i0 + 1].t <= at) i0++;
  x.save(); x.lineCap = "round"; x.lineJoin = "round";
  // the trail: the last half second, thinning and fading
  for (let j = Math.max(1, i0 - 40); j <= i0; j++) { const p = tr[j - 1], q = tr[j]; if (!p || !q) continue; const age = at - frames[j].t; if (age > 0.5) continue;
    x.globalAlpha = (1 - age / 0.5) * 0.7; x.strokeStyle = "#F5F7FA"; x.lineWidth = Math.max(lw * 0.6, q.r * 0.6 * (1 - age / 0.5)); x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(q.x, q.y); x.stroke(); }
  const q = tr[i0];
  if (q) { x.globalAlpha = 1; x.strokeStyle = "#E8762A"; x.lineWidth = lw * 0.9; x.beginPath(); x.arc(q.x, q.y, q.r + lw * 1.2, 0, 7); x.stroke(); }
  // contact: a burst ring, then the speed riding along with the ball
  if (b.contact != null) {
    const tc = frames[b.contact].t, c = tr[b.contact], since = at - tc;
    if (c && since >= 0 && since < 0.25) { const f = since / 0.25; x.globalAlpha = 1 - f; x.strokeStyle = "#E8762A"; x.lineWidth = lw * 1.4; x.beginPath(); x.arc(c.x, c.y, c.r * (1.4 + f * 3), 0, 7); x.stroke(); }
    if (q && since >= 0 && b.speed != null) { x.globalAlpha = Math.min(1, since / 0.08); x.font = `800 ${Math.round(lw * 7.5)}px Archivo, sans-serif`; x.textAlign = "left"; x.textBaseline = "bottom"; x.fillStyle = "#F5F7FA"; x.fillText(`${Math.round(b.speed * 2.237)} mph`, q.x + q.r + lw * 3, q.y - q.r - lw * 2); }
  }
  x.restore();
}

/** Footprints on the floor as each foot touches down on the approach, with the long second-to-last step measured. */
function drawSteps(x: CanvasRenderingContext2D, res: Analysis, at: number, lw: number) {
  const st = res.steps!, shown = st.filter((s) => s.t <= at + 1e-3), n = st.length, dir = res.dir || 1;
  x.save();
  for (const s of shown) {
    const age = at - s.t, a = Math.max(0.35, 1 - age * 0.6), w = lw * 7, h = lw * 2.6, y = s.y + lw * 2;
    x.globalAlpha = a; x.beginPath(); x.ellipse(s.x + dir * lw * 2, y, w, h, 0, 0, 7);
    if (s.sd === "r") { x.fillStyle = "rgba(237,241,247,.85)"; x.fill(); } else { x.strokeStyle = "rgba(237,241,247,.85)"; x.lineWidth = lw * 0.8; x.stroke(); }
  }
  // the long step: a bracket under the two footprints with its length
  const pen = st[n - 2], prior = st[n - 3];
  if (pen && prior && pen.t <= at + 1e-3 && pen.m != null) {
    // below the footprints if the frame has room, otherwise just above the floor
    const tf = x.getTransform(), room = (x.canvas.height - tf.f) / (tf.d || 1) - pen.y > lw * 22, y = room ? pen.y + lw * 9 : pen.y - lw * 5, f = Math.min(1, (at - pen.t) / 0.25);
    x.globalAlpha = 1; x.strokeStyle = "#E8762A"; x.lineWidth = lw * 0.9; x.lineCap = "round";
    const x0 = prior.x, x1 = prior.x + (pen.x - prior.x) * f;
    const tick = room ? -lw * 3 : lw * 3;
    x.beginPath(); x.moveTo(x0, y + tick); x.lineTo(x0, y); x.lineTo(x1, y); if (f >= 1) x.lineTo(x1, y + tick); x.stroke();
    if (f >= 1) { x.font = `700 ${Math.round(lw * 6.5)}px Archivo, sans-serif`; x.textAlign = "center"; x.fillStyle = "#E8762A";
      // with no room below, the label sits on the floor line behind the first footprint, away from the body
      if (room) { x.textBaseline = "top"; x.fillText(`Long step ${pen.m.toFixed(2)} m`, (x0 + x1) / 2, y + lw * 2); }
      else { x.textBaseline = "middle"; x.textAlign = dir > 0 ? "right" : "left"; x.fillText(`Long step ${pen.m.toFixed(2)} m`, x0 - dir * lw * 4, y); } }
  }
  x.restore();
}

function drawKnees(x: CanvasRenderingContext2D, k: (Pt | null)[], lw: number) {
  const hipMid = k[23] && k[24] ? (k[23][0] + k[24][0]) / 2 : null; if (hipMid == null) return;
  for (const [h, kn, a] of [[23, 25, 27], [24, 26, 28]]) {
    const H = k[h], K = k[kn], A = k[a]; if (!H || !K || !A) continue;
    const v1 = [H[0] - K[0], H[1] - K[1]], v2 = [A[0] - K[0], A[1] - K[1]], c = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]) || 1);
    const bend = 180 - (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI, f = (K[1] - H[1]) / ((A[1] - H[1]) || 1), lineX = H[0] + (A[0] - H[0]) * f;
    const caving = Math.abs(K[0] - hipMid) < Math.abs(lineX - hipMid) && bend > 8;
    x.save(); x.setLineDash([lw * 1.5, lw * 1.2]); x.strokeStyle = caving ? "rgba(255,90,95,.95)" : "rgba(52,211,153,.6)"; x.lineWidth = lw * 0.7;
    x.beginPath(); x.moveTo(H[0], H[1]); x.lineTo(A[0], A[1]); x.stroke(); x.setLineDash([]);
    if (caving) {
      x.lineWidth = lw * 1.6; x.beginPath(); x.moveTo(H[0], H[1]); x.lineTo(K[0], K[1]); x.lineTo(A[0], A[1]); x.stroke();
      x.font = `800 ${lw * 5}px Archivo, sans-serif`; x.textAlign = K[0] < hipMid ? "right" : "left"; x.textBaseline = "middle";
      const out = K[0] < hipMid ? -1 : 1, tx = Math.max(K[0] * out, lineX * out, H[0] * out, A[0] * out) * out + out * lw * 5; x.lineWidth = lw * 1.2; x.strokeStyle = "#0A111D"; x.strokeText(`Knee in ${Math.round(bend)}°`, tx, K[1]); x.fillStyle = "#FF8A8D"; x.fillText(`Knee in ${Math.round(bend)}°`, tx, K[1]);
    }
    x.restore();
  }
}

/** The measured angle at a joint: an arc between the two bones and the number of degrees. */
/** A coach's mark on the video, in the video's pixels. */
type Ink = { kind: "line" | "angle" | "pen"; pts: [number, number][] };
const INK = "#FFD24A";
const inkDeg = (m: Ink) => { const [a, b, c] = m.pts; let d = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(a[1] - b[1], a[0] - b[0])); if (d > Math.PI) d = 2 * Math.PI - d; return Math.round((d * 180) / Math.PI); };
/** What a mark measures: a line's length (in centimeters once the clip has a scale, in the plane she moves in) and its tilt from level, or an angle. */
function inkText(m: Ink, scale: number): string {
  if (m.kind === "angle") return m.pts.length === 3 ? `Angle ${inkDeg(m)}°` : "";
  const [a, b] = [m.pts[0], m.pts[m.pts.length - 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let tilt = Math.round((Math.atan2(Math.abs(b[1] - a[1]), Math.abs(b[0] - a[0])) * 180) / Math.PI);
  return `Line ${scale ? `${Math.round(len * scale * 100)} cm` : `${Math.round(len)} px`}, ${tilt}° from level`;
}
function drawInk(x: CanvasRenderingContext2D, m: Ink, lw: number, scale: number) {
  x.save(); x.lineCap = "round"; x.lineJoin = "round"; x.strokeStyle = INK; x.fillStyle = INK; x.lineWidth = lw * 0.8;
  const dot = (p: [number, number]) => { x.beginPath(); x.arc(p[0], p[1], lw * 1.3, 0, 7); x.fill(); };
  const tag = (s: string, px: number, py: number) => { x.font = `800 ${lw * 5}px Archivo, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.lineWidth = lw * 1.4; x.strokeStyle = "#0A111D"; x.strokeText(s, px, py); x.fillStyle = INK; x.fillText(s, px, py); };
  if (m.kind === "pen") { x.beginPath(); m.pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.stroke(); }
  else if (m.kind === "line" || m.pts.length < 3) {
    const [a, b] = [m.pts[0], m.pts[m.pts.length - 1]]; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); dot(a); dot(b);
    if (m.kind === "line" && Math.hypot(b[0] - a[0], b[1] - a[1]) > 4) tag(inkText(m, scale).replace(/^Line /, "").replace(/, .*/, ""), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - lw * 5);
  } else {
    const [a, b, c] = m.pts; x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.lineTo(c[0], c[1]); x.stroke(); dot(a); dot(b); dot(c);
    const r = Math.max(lw * 8, Math.min(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(c[0] - b[0], c[1] - b[1])) * 0.3);
    const a1 = Math.atan2(a[1] - b[1], a[0] - b[0]); let d = Math.atan2(c[1] - b[1], c[0] - b[0]) - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    x.globalAlpha = 0.3; x.beginPath(); x.moveTo(b[0], b[1]); x.arc(b[0], b[1], r, a1, a1 + d, d < 0); x.closePath(); x.fill(); x.globalAlpha = 1;
    const mid = a1 + d / 2; tag(`${inkDeg(m)}°`, b[0] + Math.cos(mid) * (r + lw * 6), b[1] + Math.sin(mid) * (r + lw * 6));
  }
  x.restore();
}

function drawAngle(x: CanvasRenderingContext2D, pts: (Pt | null)[], m: Mark, lw: number, color?: string) {
  const a = pts[m.pts[0]], b = pts[m.pts[1]], c = pts[m.pts[2]]; if (!a || !b || !c) return;
  const r = Math.max(lw * 9, Math.min(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(c[0] - b[0], c[1] - b[1])) * 0.35);
  let a1 = Math.atan2(a[1] - b[1], a[0] - b[0]), a2 = Math.atan2(c[1] - b[1], c[0] - b[0]); let d = a2 - a1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  const hi = color || HI(); x.save(); x.fillStyle = hi + "40"; x.strokeStyle = hi; x.lineWidth = lw * 0.7;
  x.beginPath(); x.moveTo(b[0], b[1]); x.arc(b[0], b[1], r, a1, a1 + d, d < 0); x.closePath(); x.fill(); x.stroke();
  const mid = a1 + d / 2, tx = b[0] + Math.cos(mid) * (r + lw * 7), ty = b[1] + Math.sin(mid) * (r + lw * 7);
  x.font = `800 ${lw * 5.5}px Archivo, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle";
  x.lineWidth = lw * 1.4; x.strokeStyle = "#0A111D"; x.strokeText(m.deg + "°", tx, ty); x.fillStyle = hi; x.fillText(m.deg + "°", tx, ty);
  x.restore();
}

/** Jump sensor: this phone, worn in a running belt at the small of the back, counts every jump in a session and times
 * each one for height. Nothing but the totals is saved. */
/** The jump sensor: one player (this phone or one Bluetooth sensor), or a whole team of Bluetooth sensors at once. */
function SensorModes() {
  const [m, setM] = useState<"one" | "team">("one");
  return <>
    <div className="row sensor-modes"><Seg value={m} onChange={setM} options={[["one", "One player"], ["team", "Whole team"]]} label="Jump sensor for" /></div>
    {m === "team" ? <TeamSensors /> : <SensorPanel />}
  </>;
}

function SensorPanel() {
  const ps = activePlayers();
  const [who, setWho] = useState(""), [on, setOn] = useState(false), [jumps, setJumps] = useState<SensorJump[]>([]), [secs, setSecs] = useState(0);
  const [err, setErr] = useState(""), [saved, setSaved] = useState(false), [ended, setEnded] = useState(false);
  const [kind, setKind] = useState<"phone" | "wit" | "polar" | "puck">("phone"), [link, setLink] = useState("");
  const ctr = useRef<JumpCounter | null>(null), t0 = useRef(0), stopFn = useRef<(() => void) | null>(null);
  // the live signal: readings a second and the latest g, so a new sensor can be checked before the first jump
  const tally = useRef({ n: 0, g: 0 }), [sig, setSig] = useState<{ hz: number; g: number } | null>(null);
  // every reading of the session (time, g), for the live trace and to download: real data to check the counting against
  const raw = useRef<{ t: number[]; g: number[] }>({ t: [], g: [] }), trace = useRef<HTMLCanvasElement>(null);
  const p = player(who);
  useEffect(() => () => stopFn.current?.(), []);
  useEffect(() => { if (!on) return; const id = setInterval(() => { setSecs(Math.round(performance.now() / 1000 - t0.current)); setSig({ hz: tally.current.n, g: tally.current.g }); tally.current.n = 0; }, 1000); return () => clearInterval(id); }, [on]);
  const start = async () => {
    setErr(""); setSaved(false); setEnded(false); setJumps([]); setSecs(0);
    const c = new JumpCounter(); ctr.current = c; t0.current = performance.now() / 1000;
    setSig(null); tally.current = { n: 0, g: 0 }; raw.current = { t: [], g: [] };
    const feed = (t: number, a: number) => { tally.current.n++; tally.current.g = a / GRAV; if (raw.current.t.length < 400000) { raw.current.t.push(t); raw.current.g.push(a / GRAV); } if (c.push(t, a)) setJumps([...c.jumps]); };
    const test = (window as any).__FC_TEST_SENSOR;
    if (test) { // tests: a recorded practice played back fast
      const data = synthSensor(test as number[]); let i = 0;
      const id = setInterval(() => { for (let n = 0; n < 120 && i < data.length; n++, i++) feed(data[i].t, data[i].a); if (i >= data.length) { feed(data[data.length - 1].t + 1, GRAV); clearInterval(id); } }, 16);
      stopFn.current = () => clearInterval(id); setOn(true); return;
    }
    if (kind !== "phone") { // a Bluetooth sensor: Polar or Puck.js
      try {
        const l = await (kind === "polar" ? connectPolar : kind === "wit" ? connectWit : connectPuck)(feed, () => { setErr("The sensor disconnected. Check its battery and that it's within a few meters, then start again."); setOn(false); setEnded(true); });
        setLink(l.name); stopFn.current = () => l.stop(); setOn(true);
      } catch (e: any) { if (e?.name !== "NotFoundError") setErr(e?.message || "Couldn't connect to the sensor."); }
      return;
    }
    const DM: any = (window as any).DeviceMotionEvent;
    if (!DM) { setErr("This device doesn't have a motion sensor. Open FloorCall on a phone."); return; }
    if (typeof DM.requestPermission === "function") { try { if ((await DM.requestPermission()) !== "granted") { setErr("Motion access was turned down. Allow it in Safari's settings for this site, then try again."); return; } } catch { setErr("Tap Start again to allow motion access."); return; } }
    let lock: any = null; try { lock = await (navigator as any).wakeLock?.request("screen"); } catch { /* the screen may sleep; it still counts while the page is open */ }
    let got = false;
    const on = (e: DeviceMotionEvent) => { const g = e.accelerationIncludingGravity; if (!g || g.x == null) return; got = true; feed(e.timeStamp / 1000, Math.hypot(g.x || 0, g.y || 0, g.z || 0)); };
    window.addEventListener("devicemotion", on);
    const check = setTimeout(() => { if (!got) setErr("No motion readings are coming in. Use a phone, in Safari or Chrome, with the page open."); }, 2500);
    stopFn.current = () => { window.removeEventListener("devicemotion", on); clearTimeout(check); lock?.release?.().catch?.(() => {}); };
    setOn(true);
  };
  const stop = () => { stopFn.current?.(); stopFn.current = null; setOn(false); setEnded(true); if (ctr.current) setJumps([...ctr.current.jumps]); };
  const c = ctr.current, best = c?.best || 0, avg = c?.avg || 0, hard = c?.hardest || 0;
  const save = () => {
    if (!p || !c) return;
    const rep: MotionRep = { id: uid("mo"), at: todayISO(), skill: "sensor", score: null, jump: best || null, m: { avg: avg || null, impact: hard || null, minutes: Math.round(secs / 60) }, jumps: jumps.length };
    patch("players", p.id, { motion: [rep, ...(p.motion || [])].slice(0, 60) }); setSaved(true);
  };
  const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  // the live trace: the last six seconds of readings, the free-fall line, and each counted jump shaded
  useEffect(() => {
    if (!on) return; let raf = 0;
    const draw = () => {
      const cv = trace.current, R = raw.current; raf = requestAnimationFrame(draw); if (!cv || !R.t.length) return;
      const x = cv.getContext("2d"); if (!x) return; const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, h);
      const tN = R.t[R.t.length - 1], span = 6, top = 4, X = (t: number) => w - ((tN - t) / span) * w, Y = (g: number) => h - 4 - (Math.min(top, Math.max(0, g)) / top) * (h - 8);
      for (const j of ctr.current?.jumps || []) { if (j.t + j.flight < tN - span) continue; x.fillStyle = "rgba(52,211,153,.16)"; x.fillRect(X(j.t), 0, Math.max(2, X(j.t + j.flight) - X(j.t)), h); }
      x.lineWidth = 1; x.setLineDash([4, 4]); x.strokeStyle = "rgba(255,184,107,.7)"; x.beginPath(); x.moveTo(0, Y(0.45)); x.lineTo(w, Y(0.45)); x.stroke();
      x.strokeStyle = "rgba(237,241,247,.25)"; x.beginPath(); x.moveTo(0, Y(1)); x.lineTo(w, Y(1)); x.stroke(); x.setLineDash([]);
      x.strokeStyle = "#7DB4FF"; x.lineWidth = 1.6; x.beginPath(); let first = true;
      for (let i = R.t.length - 1; i >= 0 && R.t[i] >= tN - span; i--) { const px = X(R.t[i]), py = Y(R.g[i]); if (first) { x.moveTo(px, py); first = false; } else x.lineTo(px, py); }
      x.stroke();
    };
    draw(); return () => cancelAnimationFrame(raf);
  }, [on]);
  /** Every reading of the session as a spreadsheet, with the jumps counted: to check the counting against real data. */
  const download = () => {
    const R = raw.current; if (!R.t.length) return; const t0r = R.t[0];
    const lines = [`# FloorCall jump sensor, ${new Date().toISOString()}, sensor: ${kind}${link ? " (" + link + ")" : ""}, ${R.t.length} readings, ${jumps.length} jumps counted`,
      ...jumps.map((j, i) => `# jump ${i + 1}: at ${(j.t - t0r).toFixed(3)} s, ${j.flight.toFixed(3)} s in the air, ${(j.height / 0.0254).toFixed(1)} in, ${j.impact.toFixed(2)} g landing`),
      "seconds,g", ...R.t.map((t, i) => `${(t - t0r).toFixed(4)},${R.g[i].toFixed(4)}`)];
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    a.href = url; a.download = `floorcall-jumps-${todayISO()}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  return <>
    <p className="muted mo-lead">Count every jump in a practice and time each one for height, with just this phone. Slip it into a snug running belt or the waistband at the small of the back, screen in, tap Start, and play. Hang time is measured the same way jump mats measure it.</p>
    <div className="grid2 mo-grid">
      <Card title="Session">
        <div className="stack">
          <label className="field"><span className="label">Player</span>
            <select className="input" value={who} onChange={(e) => { setWho(e.target.value); setSaved(false); }} aria-label="Player" disabled={on}>
              <option value="">Anyone (don't save)</option>{ps.map((x) => <option key={x.id} value={x.id}>{playerName(x.id)}</option>)}
            </select></label>
          <div><div className="label">Sensor</div><Seg value={kind} onChange={(v) => { if (!on) setKind(v); }} options={[["phone", "This phone"], ["wit", "WitMotion"], ["polar", "Polar"], ["puck", "Puck.js"]]} label="Sensor" /></div>
          {kind !== "phone" && <p className="small muted sensor-bt">{kind === "wit" ? "A WitMotion Bluetooth 5.0 sensor (the WT901BLECL, about $50): charge it, clip or tape it snug at the small of the back, switch it on, then tap Start and pick it (its name starts with WT). It's set to 100 readings a second automatically." : kind === "polar" ? "The Polar H10 chest strap or the Verity Sense armband (wear it on the upper arm or clip it to the waistband at the back). Wake it, then tap Start and pick it from the list." : "A Puck.js ($40, programmable) in a pouch at the small of the back. Tap Start and pick it; it's set up automatically. Stand still for a second after it connects while it calibrates."} Bluetooth works in Chrome on Android, Mac, Windows and Chromebooks; on iPhone, use the Bluefy browser. Most fitness bands (Fitbit, Mi Band, Whoop) don't share raw motion with other apps, so they can't time jumps.{link && on ? ` Connected to ${link}.` : ""}</p>}
          {kind === "phone" && <ul className="small muted sensor-tips">
            <li>Snug matters: a loose phone bounces and adds fake hang time. A running belt from any sporting goods store is ideal.</li>
            <li>Keep this page open. The phone counts with the screen locked on most phones, but not if you switch apps.</li>
            <li>Use one phone per player. Old phones work; nothing needs a signal.</li>
          </ul>}
          <div className="row">{on ? <button className="btn primary" onClick={stop}>Stop</button> : <button className="btn primary" onClick={start}>{ended ? "Start a new session" : "Start"}</button>}</div>
          {on && sig && <p className={"small sensor-sig" + (sig.hz < 50 && secs >= 3 ? " low" : "")} role="status"><b>{sig.hz}</b> readings a second · <b>{sig.g.toFixed(2)} g</b>{sig.hz < 50 && secs >= 3 ? (kind === "wit" ? " · Too slow to time jumps well (it needs about 100). Switch the sensor off and on, then Start again; FloorCall sets it to 100 when it connects." : " · Too slow to time jumps well (it needs about 100).") : secs < 4 ? " · Standing still should read about 1.00 g." : ""}</p>}
          {on && <div className="sensor-trace"><canvas ref={trace} aria-label="The sensor's readings over the last six seconds" /><span className="small muted">Each jump shows as a dip below the dashed line (in the air) and a spike (the landing); counted jumps turn green.</span></div>}
          {ended && raw.current.t.length > 0 && <p className="small"><button className="linkish" onClick={download}>Download the readings</button> <span className="muted">(a spreadsheet of every reading and each jump counted)</span></p>}
          {err && <p className="banner warn" role="alert">{err}</p>}
        </div>
      </Card>
      <Card title={on ? "Counting" : ended ? "Session done" : "Jumps"} className="sensor-board">
        <div className="sensor-score" aria-live="polite"><b>{jumps.length}</b><span>jumps</span></div>
        <div className="kpis">
          <Kpi label="Last" value={jumps.length ? inches(jumps[jumps.length - 1].height) + " in" : "—"} />
          <Kpi label="Best" value={best ? inches(best) + " in" : "—"} />
          <Kpi label="Average" value={avg ? inches(avg) + " in" : "—"} />
          <Kpi label="Hardest landing" value={hard ? hard.toFixed(1) + " g" : "—"} />
          <Kpi label="Time" value={mmss(secs)} />
        </div>
        {ended && jumps.length > 0 && <div className="row">{p ? <button className="btn primary" disabled={saved} onClick={save}>{saved ? `Saved to ${p.first ? p.first + "'s" : "their"} history` : `Save to ${p.first || "the player"}'s history`}</button> : <span className="small muted">Pick a player to save this session; it adds to their jumps on the Workload card.</span>}</div>}
        {jumps.length > 0 && <ol className="sensor-list" reversed>{jumps.slice(-8).reverse().map((j, i) => <li key={jumps.length - i}><b>{inches(j.height)} in</b><span>{j.flight.toFixed(2)} s in the air</span><span>{j.impact.toFixed(1)} g landing</span></li>)}</ol>}
      </Card>
    </div>
    <p className="keys">Height from hang time (h = g·t²/8). Tucking the legs before landing adds a little hang time, so compare a player with themselves over time. A hard landing is over about 6 g at the hips; lots of them in a session is worth a look on the Workload card.</p>
  </>;
}

/** The model swing every rep is compared with: arms back low, bow and arrow, high contact, snap, soft landing. */
const MODEL_COLOR = "#34D399";
let MODEL: { fr: PoseFrame[]; an: Analysis } | null = null;
const model = () => (MODEL ||= (() => { const fr = synthAttack({ fps: 60 }); return { fr, an: analyze(fr, "attack", { heightM: 1.7 }) }; })());
/** The model's skeleton at the same moment of the swing as the player (lined up phase by phase), sized and placed on her. */
function ghostAt(res: Analysis, frames: PoseFrame[], i: number): (Pt | null)[] | null {
  const M = model(), ids = ["plant", "takeoff", "draw", "contact", "landing"];
  const pairs = ids.map((id) => [res.phases.find((p) => p.id === id)?.t, M.an.phases.find((p) => p.id === id)?.t]).filter((x): x is [number, number] => x[0] != null && x[1] != null);
  if (pairs.length < 2 || !res.bodyPx || !M.an.bodyPx) return null;
  const t = frames[i].t; let mt: number;
  if (t <= pairs[0][0]) mt = pairs[0][1] + (t - pairs[0][0]);
  else if (t >= pairs[pairs.length - 1][0]) mt = pairs[pairs.length - 1][1] + (t - pairs[pairs.length - 1][0]);
  else { let j = 0; while (t > pairs[j + 1][0]) j++; const [a, b] = [pairs[j], pairs[j + 1]]; mt = a[1] + ((t - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1]); }
  let j = 0; while (j + 1 < M.fr.length && M.fr[j + 1].t <= mt) j++;
  const mk = M.fr[j].k, pk = frames[i].k, hp = (k: (Pt | null)[]) => { const a = k[23], b = k[24]; return a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : a || b; };
  const ph = hp(pk), mh = hp(mk); if (!ph || !mh) return null;
  const sc = res.bodyPx / M.an.bodyPx, flip = (res.dir || 1) === (M.an.dir || 1) ? 1 : -1;
  return mk.map((p) => (p ? [ph[0] + (p[0] - mh[0]) * sc * flip, ph[1] + (p[1] - mh[1]) * sc, 1] as Pt : null));
}
/** What each phase should look like, and which checks belong to it. */
const GUIDE: { id: string; title: string; text: string; checks: string[] }[] = [
  { id: "plant", title: "Approach and plant", text: "Start slow and finish fast. The second-to-last step is the longest; the heels plant out ahead of the hips, knees bend to about 100–130°, and both arms swing back low behind the hips: the bow being drawn.", checks: ["steps", "orient-step", "close-time", "approach", "accel", "brake", "load", "com-drop", "arms-back", "valgus-plant"] },
  { id: "takeoff", title: "Takeoff", text: "Both arms whip forward and up together as the ankles, knees and hips straighten all the way. The arm swing alone adds inches.", checks: ["propel", "extend", "arms-up", "leg-drive"] },
  { id: "draw", title: "Bow and arrow", text: "The hitting elbow pulls back behind the shoulder and up at ear level, hand by the ear and elbow bent about 90°. The off arm reaches up at the ball. Shoulders turn sideways to the net.", checks: ["bow", "draw", "ear", "lead-arm", "separation"] },
  { id: "contact", title: "High contact", text: "The elbow leads and the forearm whips through. Contact at full reach, a little in front of the hitting shoulder, at the very top of the jump, as the off arm pulls down.", checks: ["sequence", "whip", "arm-whip", "hand-speed", "reach", "high", "contact-height", "arm-up", "in-front", "top", "trunk-snap"] },
  { id: "snap", title: "Snap and follow-through", text: "The wrist snaps over the top of the ball for topspin, and the arm keeps going down and across the body to the opposite hip.", checks: ["snap", "follow"] },
  { id: "landing", title: "Landing", text: "Toes first on both feet at once, knees and hips already bent and the chest a little forward, then sinking deep to soak it up. From the front: knees straight over the feet, never caving in, trunk centered, feet about shoulder width. These are the checks of the Landing Error Scoring System, the standard ACL-risk screen.", checks: ["landing-screen", "two-feet", "ic-knee", "ic-hip", "ic-trunk", "toe-heel", "knee-disp", "trunk-disp", "land-knee", "valgus-ic", "valgus", "sep", "lat-trunk", "stance", "asym", "drift"] },
];

const STATUS: Record<string, string> = { good: "Good", ok: "Close", work: "Work on it", info: "" };

/** Her rep next to the model, phase by phase: the two pictures, what it should look like, and each check. */
function ModelCompare({ res, strip }: { res: Analysis; strip: { id: string; label: string; t: number; img: string }[] }) {
  const [mstrip, setM] = useState<{ id: string; img: string }[]>([]);
  useEffect(() => { const M = model(); phaseStrip(M.fr, M.an, null, [3200, 1100], true).then(setM); }, []);
  const byId = Object.fromEntries(res.metrics.map((m) => [m.id, m]));
  return <div className="mo-compare">
    <div className="mo-compare-hd"><h3>Their swing next to the model</h3><span className="small muted">Left: their rep. Right: the model swing, at the same phase.</span></div>
    {GUIDE.map((g) => {
      const mine = strip.find((f) => f.id === g.id), theirs = mstrip.find((f) => f.id === g.id), checks = g.checks.map((c) => byId[c]).filter((m): m is NonNullable<typeof m> => !!m && m.value != null);
      const worst = checks.some((m) => m.status === "work") ? "work" : checks.some((m) => m.status === "ok") ? "ok" : checks.length ? "good" : "info";
      return <section key={g.id} className={"mo-phase " + worst}>
        <div className="mo-pics">
          <figure>{mine ? <img src={mine.img} alt={`Their ${g.title.toLowerCase()} at ${mine.t.toFixed(2)} s`} /> : <div className="mo-noimg" />}<figcaption>Theirs{mine ? ` · ${mine.t.toFixed(2)} s` : ""}</figcaption></figure>
          <figure>{theirs ? <img src={theirs.img} alt={`The model ${g.title.toLowerCase()}`} /> : <div className="mo-noimg" />}<figcaption>Model</figcaption></figure>
        </div>
        <div className="mo-phase-txt">
          <h4>{g.title}{worst !== "info" && <i className={"mo-tag " + worst}>{STATUS[worst]}</i>}</h4>
          <p className="small muted">{g.text}</p>
          <ul className="mo-checks">{checks.map((m) => <li key={m.id} className={m.status}><span>{m.label}</span><b>{m.text}</b>{m.status !== "good" && m.status !== "info" && <em>{m.cue}</em>}</li>)}</ul>
        </div>
      </section>;
    })}
  </div>;
}

const THEN_COLOR = SEQ_COLORS[1];
/** Before and after: one of her earlier saved reps laid over today's (or beside it), lined up on contact or takeoff,
 * scaled to the same size and facing the same way, with every measurement then and now. Earlier poses are kept on
 * this device when a rep is saved. */
function BeforeAfter({ res, frames, past, name }: { res: Analysis; frames: PoseFrame[]; past: MotionRep[]; name: string }) {
  const [kept, setKept] = useState<MotionRep[]>([]), [pick, setPick] = useState(""), [then, setThen] = useState<RepPose | null>(null);
  const [t, setT] = useState(0), [play, setPlay] = useState(false), [side, setSide] = useState(false), [all, setAll] = useState(false), cv = useRef<HTMLCanvasElement>(null);
  const ids = past.map((r) => r.id).join(",");
  useEffect(() => { let live = true; keptIds(past.map((r) => r.id)).then((k) => { if (!live) return; const ks = past.filter((r) => k.has(r.id)); setKept(ks); setPick((x) => (ks.some((r) => r.id === x) ? x : ks[0]?.id || "")); }); return () => { live = false; }; }, [ids]);
  useEffect(() => { let live = true; setThen(null); if (pick) getRep(pick).then((r) => live && setThen(r)); return () => { live = false; }; }, [pick]);
  const ov = useMemo(() => (then ? overlayer({ frames, dir: res.dir || 1, bodyPx: res.bodyPx || 0, phases: res.phases }, then) : null), [then, frames, res]);
  const span = useMemo(() => { if (!then || !ov) return [0, 1]; const a0 = frames[0].t, a1 = frames[frames.length - 1].t, b0 = then.frames[0].t - ov.offset, b1 = then.frames[then.frames.length - 1].t - ov.offset; return [Math.min(a0, b0), Math.max(a1, b1)]; }, [then, ov, frames]);
  useEffect(() => { if (ov) setT(res.phases.find((p) => p.id === ov.anchor)?.t ?? frames[0].t); }, [ov]);
  useEffect(() => {
    if (!play) return; let raf = 0, last = performance.now();
    const tick = (now: number) => { setT((x) => { const nx = x + ((now - last) / 1000) * 0.35; return nx > span[1] ? span[0] : nx; }); last = now; raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [play, span]);
  const near = (x: number) => { let lo = 0, hi = frames.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (frames[m].t < x) lo = m + 1; else hi = m; } return lo; };
  // the camera: a fixed height band (floor to her highest reach in either rep), following her hips, so she stays big
  const band = useMemo(() => {
    if (!ov) return null; let y0 = Infinity, y1 = -Infinity;
    const add = (k: (Pt | null)[] | null) => k?.forEach((p) => { if (p && (p[2] ?? 1) >= 0.3) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } });
    for (let x = span[0]; x <= span[1]; x += 0.04) { add(frames[near(x)].k); add(ov.poseAt(x)); }
    if (res.ground != null) y1 = Math.max(y1, res.ground);
    return Number.isFinite(y0) ? { y0, y1, sh: (res.bodyPx || 400) * 0.42 } : null;
  }, [ov, span]);
  const hipX = (k: (Pt | null)[] | null) => { const a = k?.[23], b = k?.[24]; return a && b ? (a[0] + b[0]) / 2 : (a || b)?.[0] ?? null; };
  const camX = useRef<number | null>(null);
  useEffect(() => {
    const c = cv.current; if (!c || !ov || !band) return; const x = c.getContext("2d"); if (!x) return;
    const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1; c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#0A111D"; x.fillRect(0, 0, c.width, c.height);
    const ii = near(Math.max(frames[0].t, Math.min(frames[frames.length - 1].t, t))), tk = ov.poseAt(Math.max(span[0], Math.min(span[1], t)));
    const bh = band.y1 - band.y0, k = Math.min(c.height / (bh * 1.16), c.width / (band.sh * (side ? 4.4 : 2.6)));
    const want = hipX(frames[ii].k) ?? hipX(tk) ?? 0, cx = (camX.current = camX.current == null || Math.abs(camX.current - want) > band.sh * 3 ? want : camX.current + (want - camX.current) * 0.35);
    x.setTransform(k, 0, 0, k, c.width / 2 - cx * k, (c.height - bh * k) / 2 - band.y0 * k);
    const lw = (3 * dpr) / k, hand = res.hand === "L" ? [11, 13, 15] : [12, 14, 16], w = c.width / k;
    if (res.ground != null) { x.strokeStyle = "rgba(237,241,247,.22)"; x.lineWidth = lw * 0.6; x.beginPath(); x.moveTo(cx - w, res.ground); x.lineTo(cx + w, res.ground); x.stroke(); }
    const move = (k2: (Pt | null)[] | null, dx: number) => k2 && k2.map((p) => (p ? [p[0] + dx, p[1], p[2]] as Pt : null));
    if (tk) { x.save(); if (!side) { x.globalAlpha = 0.95; x.setLineDash([lw * 2.4, lw * 1.2]); } drawSkeleton(x, move(tk, side ? band.sh : 0)!, true, hand, lw * (side ? 1 : 0.9), THEN_COLOR); x.restore(); }
    drawSkeleton(x, move(frames[ii].k, side ? -band.sh : 0)!, true, hand, lw);
  });
  if (!kept.length) return past.length ? null : <p className="small muted mo-ba-hint">Save this rep to {name ? `${name}'s` : "their"} history and the next one can be laid right over it, before and after.</p>;
  const diff = then ? metricDiff(res.metrics.filter((m) => m.status !== "info" || m.value != null), then.metrics) : [];
  const better = diff.filter((d) => d.move === "better").length, worse = diff.filter((d) => d.move === "worse").length, other = diff.filter((d) => d.move === "changed").length;
  // what moved first: better, then worse, then other changes; the unchanged ones only on request
  const order = { better: 0, worse: 1, changed: 2, same: 3 } as const, rows = [...diff].sort((a, b) => order[a.move] - order[b.move]).filter((d) => all || d.move !== "same");
  const when = (r: MotionRep) => new Date(r.at + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const phase = res.phases.reduce<string>((a, p) => (p.t <= t + 1e-3 ? p.label : a), "");
  return <section className="card mo-ba" aria-label="Before and after">
    <div className="mo-ba-hd"><h3>Before and after</h3>
      <label className="small">Then <select className="input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Earlier rep">{kept.map((r) => <option key={r.id} value={r.id}>{when(r)}{r.score != null ? `, score ${r.score}` : ""}{r.jump != null ? `, ${inches(r.jump)} in` : ""}</option>)}</select></label>
      <Seg value={side ? "side" : "over"} options={[["over", "Overlay"], ["side", "Side by side"]]} onChange={(v) => setSide(v === "side")} label="Layout" />
    </div>
    {then && ov && <>
      <div className="mo-ba-stage"><canvas ref={cv} aria-label={`Today's rep with the one from ${when(kept.find((r) => r.id === pick)!)}${side ? " beside it" : " laid over it"}`} />
        <div className="mo-ba-key small"><span><i className="now" />Now</span><span><i className="then" style={{ borderColor: THEN_COLOR }} />Then, {when(kept.find((r) => r.id === pick)!)}</span>{phase && <b>{phase}</b>}</div></div>
      <div className="mo-scrub"><button className="btn sm" onClick={() => setPlay(!play)}>{play ? "Pause" : "Play"}</button>
        <input type="range" min={span[0]} max={span[1]} step={0.005} value={t} onChange={(e) => { setPlay(false); setT(+e.target.value); }} aria-label="Before and after time" />
        {res.phases.map((p) => <button key={p.id} className="btn sm ghost mo-ba-ph" aria-pressed={Math.abs(p.t - t) < 0.02} onClick={() => { setPlay(false); setT(p.t); }}>{p.label}</button>)}</div>
      <p className="small muted">Lined up on {res.phases.find((p) => p.id === ov.anchor)?.label.toLowerCase() || "the start"}, scaled to the same size{(then.dir || 1) !== (res.dir || 1) ? " and turned to face the same way" : ""}.</p>
      {(then.jump != null && res.jump != null) || (then.score != null && res.score != null) ? <p className="mo-ba-sum">
        {then.score != null && res.score != null && <span>Mechanics <b>{then.score} → {res.score}</b></span>}
        {then.jump != null && res.jump != null && <span>Jump <b>{inches(then.jump)} → {inches(res.jump)} in</b></span>}
        {diff.length > 0 && <span>{better} better, {worse} worse{other ? `, ${other} changed` : ""}</span>}</p> : null}
      {diff.length > 0 && !rows.length && <p className="small muted">No measured change between the two reps.</p>}
      {rows.length > 0 && <table className="mo-ba-table"><thead><tr><th>Check</th><th>Then</th><th>Now</th><th><span className="sr">Change</span></th></tr></thead>
        <tbody>{rows.map((d) => <tr key={d.id} className={d.move}><td>{d.label}</td><td>{d.then}</td><td>{d.now}</td><td>{d.move === "better" ? "Better" : d.move === "worse" ? "Worse" : d.move === "same" ? "Same" : ""}</td></tr>)}</tbody></table>}
      {diff.some((d) => d.move === "same") && <button className="linkish small" onClick={() => setAll(!all)}>{all ? "Show only what changed" : `Show all ${diff.length} checks`}</button>}
    </>}
  </section>;
}

function Results({ res, reach, prev, canSave, saved, onSave, name, fps, strip, frames, past = [] }: { past?: MotionRep[]; frames?: PoseFrame[] | null; res: Analysis; reach?: number | null; prev: MotionRep | null; canSave: boolean; saved: boolean; onSave: () => void; name: string; fps: number | null; strip: { id: string; label: string; t: number; img: string }[] }) {
  const body = res.metrics.filter((m) => m.group !== "Ball"), graded = body.filter((m) => m.status !== "info"), info = body.filter((m) => m.status === "info" && m.value != null);
  const ballMs = res.metrics.filter((m) => m.group === "Ball");
  const delta = (id: string, v: number | null) => { const pv = prev?.m[id]; if (pv == null || v == null) return null; const d = v - pv; return Math.abs(d) < 1e-6 ? null : d; };
  return <div className="mo-results">
    <div className="mo-hero">
      {res.score != null && <div className="mo-score" style={{ ["--s" as any]: res.score }}><b>{res.score}</b><span>Mechanics</span></div>}
      {res.jump != null && <div className="mo-big"><b>{inches(res.jump)}<small> in</small></b><span>Jump height · {Math.round(res.jump * 100)} cm · {res.flight!.toFixed(2)} s in the air</span>
        {(res.skill === "attack" || res.skill === "block" || res.skill === "jump") && (reach ? <span className="mo-touch">Touch height about <b>{feetInches(reach + res.jump)}</b> ({feetInches(reach)} reach + jump)</span> : <span className="small muted mo-touch-hint">Add their standing reach on their player page to see touch height.</span>)}
        {prev?.jump != null && (inches(res.jump) === inches(prev.jump) ? <em>Same as last saved</em> : <em className={res.jump >= prev.jump ? "up" : "down"}>{res.jump >= prev.jump ? "+" : "−"}{Math.abs(inches(res.jump) - inches(prev.jump))} in vs last saved</em>)}</div>}
      {(() => { const b = bestBefore(past, res.skill, res.test ? past.find((r) => r.test)?.test : undefined), pb: string[] = [];
        if (b.n && res.jump != null && b.jump != null && res.jump > b.jump + 0.005) pb.push(`jump (+${Math.max(1, inches(res.jump) - inches(b.jump))} in)`);
        if (b.n && res.score != null && b.score != null && res.score > b.score) pb.push(`mechanics score (+${res.score - b.score})`);
        return pb.length ? <div className="mo-pb" role="status"><b>New personal best</b><span>{pb.join(" and ")}{name ? ` for ${name}` : ""}. Save it to keep it.</span></div> : null; })()}
      {res.cues.length > 0 && <div className="mo-fix"><h3>Fix first</h3><ol>{fixMoments(res).map((f) => <li key={f.id}>{f.cue}{f.t != null && <> <button className="mo-at" onClick={() => window.dispatchEvent(new CustomEvent("mo-seek", { detail: f.t }))} aria-label={`See it: ${f.phase} at ${f.t.toFixed(2)} seconds`}>See it · {f.phase} {f.t.toFixed(2)} s</button></>}</li>)}</ol></div>}
      {res.cues.length === 0 && <div className="mo-fix"><h3>Clean rep</h3><p className="small">Everything measured is in range. Save it as a reference to compare later reps against.</p></div>}
    </div>
    {res.tracker && <p className="small muted mo-tracker">Tracked with {res.tracker.name}{res.tracker.conf != null ? `, ${Math.round(Math.min(1, res.tracker.conf) * 100)}% average joint confidence` : ""}.{res.tracker.note ? " " + res.tracker.note : ""}</p>}
    {res.quality != null && <p className={"mo-quality " + (res.quality >= 0.9 ? "good" : res.quality >= 0.7 ? "ok" : "work")}><b>Tracking: {Math.round(res.quality * 100)}% of frames clear.</b> {res.quality >= 0.9 ? "Every joint was seen clearly through the rep." : res.quality >= 0.7 ? "A few frames were filled in; the numbers are close." : "Parts of the body were hidden or blurry for much of the rep, so some numbers may be off. Film from the side with the whole body in frame, in good light, in slow motion if you can."}</p>}
    {res.style && <div className="mo-style"><span className="small muted">Arm swing</span><b>{res.style.name}</b><p className="small">{res.style.note} Textbooks teach bow and arrow; a study of Olympic hitters found most actually swing circular or snap. Any of them can work: what matters is a high, fast, in-front contact.</p></div>}
    {ballMs.length > 0 && <BallCard res={res} ms={ballMs} />}
    {res.test?.kind === "tuck" && <JumpBars res={res} />}
    {res.seq && <SeqChart res={res} />}
    {res.skill === "attack" && <ModelCompare res={res} strip={strip} />}
    {frames && <BeforeAfter res={res} frames={frames} past={past} name={name} />}
    {res.skill !== "attack" && strip.length > 0 && <div className="mo-strip" role="list" aria-label="The rep, phase by phase">{strip.map((f) => <figure key={f.id} role="listitem"><img src={f.img} alt={`${f.label} at ${f.t.toFixed(2)} s`} /><figcaption><b>{f.label}</b><span>{f.t.toFixed(2)} s</span></figcaption></figure>)}</div>}
    {res.skill !== "attack" && <div className="mo-metrics">{graded.map((m) => <div key={m.id} className={"mo-m " + m.status}>
      <div className="mo-m-hd"><span>{m.label}</span><i>{STATUS[m.status]}</i></div>
      <b>{m.text}</b>
      <span className="small muted">Target: {m.target}{(() => { const d = delta(m.id, m.value); return d != null ? ` · ${d > 0 ? "+" : "−"}${Math.abs(d) < 1 ? Math.abs(d).toFixed(2) : Math.round(Math.abs(d))} vs last` : ""; })()}</span>
      {m.status !== "good" && <p className="small">{m.cue}</p>}
    </div>)}</div>}
    {info.length > 0 && <div className="mo-info">{info.filter((m) => m.id !== "jump").map((m) => <div key={m.id}><span className="small muted">{m.label}</span><b>{m.text}</b><span className="small muted">{m.cue}</span></div>)}</div>}
    {(() => { const plan = drillsFor(res.metrics); return plan.length > 0 && <section className="mo-drills" aria-label="Drills for this week">
      <h3>This week's drills</h3>
      <p className="small muted">For what to fix first. Two or three short sessions a week, all season: that's how the landing programs that cut knee injuries in young athletes are run.</p>
      <ol>{plan.map((d) => <li key={d.label}><span className="small muted">For: {d.label.toLowerCase()}</span>{d.drills.slice(0, 2).map((x) => <div key={x.name} className="mo-drill"><b>{x.name}</b><span className="mo-dose">{x.dose}</span><p className="small">{x.how}</p></div>)}</li>)}</ol>
    </section>; })()}
    {frames && res.series && <div className="row mo-export"><span className="small muted">The raw numbers:</span>
      <button className="btn sm" onClick={() => download(anglesCsv(res), "floorcall-rep-angles.csv", "text/csv")}>Angles (.csv)</button>
      <button className="btn sm" onClick={() => download(trc(frames, res, "floorcall-rep.trc"), "floorcall-rep.trc")} title="Marker positions for OpenSim, Sports2D and Pose2Sim">Positions (.trc)</button>
      <button className="btn sm" onClick={() => download(mot(res), "floorcall-rep.mot")} title="Angles for OpenSim">Angles (.mot)</button></div>}
    <div className="row">
      <button className="btn" onClick={() => { document.body.classList.add("print-motion"); const done = () => { document.body.classList.remove("print-motion"); window.removeEventListener("afterprint", done); }; window.addEventListener("afterprint", done); window.print(); setTimeout(done, 1500); }} title="A one-page report of this rep for the player, a parent or a trainer">Print report</button>
      {canSave ? <button className="btn primary" disabled={saved} onClick={onSave}>{saved ? `Saved to ${name ? name + "'s" : "their"} history` : `Save to ${name || "the player"}'s history`}</button> : <span className="small muted">Pick a player above to save this rep and track it over time.</span>}</div>
    <p className="mo-print-hd" aria-hidden="true">{name ? `${name} · ` : ""}{SKILLS.find((x) => x[0] === res.skill)?.[1]} · {new Date().toLocaleDateString()} · FloorCall motion lab</p>
    {fps != null && fps < 50 && <p className="banner mo-fps">This clip was filmed at about {fps} frames a second, so jump height is good to about {fps <= 30 ? 2 : 1} inches and fast arms blur. Filming in slow motion (120 or 240) sharpens every number.</p>}
    <p className="keys">Measured from the video with a body-tracking model, {res.view === "side" ? "side view" : "front view"}, {res.hand === "L" ? "left" : "right"} hand. Jump height comes from hang time; speeds and reach are scaled from the player's height. Use it to compare reps and track progress, alongside your own eye.</p>
  </div>;
}

/** The kinematic sequence, the chart pitching and golf labs lead with: each link's turning speed through the swing
 * (scaled to its own peak), with the peaks marked. Good swings peak in order, trunk to hand, like a whip. */
function SeqChart({ res }: { res: Analysis }) {
  const q = res.seq!, tc = res.phases.find((p) => p.id === "contact")?.t ?? q.t[q.t.length - 1], W = 640, H = 196, P = { l: 14, r: 14, t: 56, b: 24 };
  const t0 = q.t[0], t1 = q.t[q.t.length - 1], X = (t: number) => P.l + ((t - t0) / (t1 - t0 || 1)) * (W - P.l - P.r), Y = (v: number) => P.t + (1 - v) * (H - P.t - P.b);
  const m = res.metrics.find((x) => x.id === "sequence");
  // peak labels: stagger into rows so close peaks don't collide
  const rows: number[][] = [[], [], [], []], lab = q.links.map((l) => { const x = X(l.peak), r = rows.findIndex((xs) => xs.every((o) => Math.abs(o - x) > 84)); (rows[r] || rows[3]).push(x); return { x, r: Math.max(0, r) }; });
  return <figure className="jc mo-seq">
    <figcaption><b>Kinematic sequence</b>{q.links.map((l, k) => <span key={l.name} className="jc-key"><i style={{ background: SEQ_COLORS[k] }} />{l.name} <b>{Math.round((l.peak - tc) * 1000)} ms</b></span>)}</figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Kinematic sequence: ${m?.text || ""}. Peak times relative to contact: ${q.links.map((l) => `${l.name} ${Math.round((l.peak - tc) * 1000)} ms`).join(", ")}.`}>
      <line x1={P.l} x2={W - P.r} y1={Y(0)} y2={Y(0)} className="jc-grid" />
      <line x1={X(tc)} x2={X(tc)} y1={P.t - 6} y2={H - P.b} className="jc-phase" /><text x={X(tc) + 4} y={H - 8} className="jc-ax">Contact</text>
      {q.links.map((l, k) => <path key={l.name} d={"M" + l.v.map((v, i) => `${X(q.t[i]).toFixed(1)} ${Y(v).toFixed(1)}`).join("L")} fill="none" stroke={SEQ_COLORS[k]} strokeWidth={2} strokeLinejoin="round" />)}
      {q.links.map((l, k) => <g key={l.name}><line x1={X(l.peak)} x2={X(l.peak)} y1={Y(1)} y2={12 + lab[k].r * 11 + 4} className="jc-now" style={{ opacity: 0.35 }} />
        <circle cx={X(l.peak)} cy={Y(1)} r={5} fill={SEQ_COLORS[k]} stroke="var(--surface)" strokeWidth={2}><title>{`${l.name} peaks ${Math.round((l.peak - tc) * 1000)} ms ${l.peak <= tc ? "before" : "after"} contact`}</title></circle>
        <text x={lab[k].x} y={12 + lab[k].r * 11} className="jc-ax mo-seq-lab" textAnchor="middle">{l.name}</text></g>)}
    </svg>
    {m?.status === "info" && <p className="small mo-seq-warn">Too few frames to grade the order at this frame rate. Film in slow motion (120 or 240 fps) and this chart becomes exact.</p>}
    <p className="small muted">How fast each part turned, scaled to its own top speed. In a whip-like swing the peaks run in order, trunk first and hand last, each a few hundredths of a second after the one before.</p>
  </figure>;
}

/** The ball's numbers, radar-gun style: speed first and biggest, then the angle and the toss. */
function BallCard({ res, ms }: { res: Analysis; ms: Metric[] }) {
  const get = (id: string) => ms.find((m) => m.id === id), sp = get("ball-speed"), la = get("launch"), to = get("toss"), sc = get("ball-scale"), miss = get("ball-seen");
  if (!sp && !la && !to) return <div className="mo-ball miss"><b>Ball</b><p className="small">{miss?.cue}</p></div>;
  return <div className="mo-ball">
    {sp && <div className="mo-ball-big"><b>{Math.round(sp.value! * 2.237)}<small> mph</small></b><span>{sp.label} · {Math.round(sp.value! * 3.6)} km/h</span></div>}
    <div className="mo-ball-rest">
      {la && <div><span className="small muted">{la.label}</span><b>{la.text}</b><span className="small muted">{la.target}</span></div>}
      {to && <div><span className="small muted">{to.label}</span><b>{to.text.split(",")[0]}</b><span className="small muted">{to.text.split(",")[1]?.trim()}</span></div>}
      {sc && <div><span className="small muted">Scale</span><b>{res.ball?.contact != null ? sc.text : "—"}</b></div>}
    </div>
    <p className="small muted">{[sp?.cue, res.skill === "pass" || res.skill === "set" ? la?.cue : "", to?.cue].filter(Boolean).join(" ")}</p>
  </div>;
}

/** Tuck jumps, jump by jump: the height of each, with the flaws seen on that jump. */
function JumpBars({ res }: { res: Analysis }) {
  const js = res.test!.jumps, W = 640, H = 150, P = { l: 30, r: 10, t: 22, b: 40 }, hi = Math.max(...js.map((j) => j.h), 0.01);
  const bw = (W - P.l - P.r) / js.length, best = js.reduce((a, j, i) => (j.h > js[a].h ? i : a), 0);
  const NAMES: Record<string, string> = { valgus: "knees in", thighs: "thighs low", uneven: "uneven", width: "feet width", stagger: "feet staggered", timing: "feet uneven", pause: "paused", spot: "drifted" };
  return <figure className="jc mo-jumps">
    <figcaption><b>Jump by jump</b><span className="jc-key"><i style={{ background: SEQ_COLORS[0] }} />Height</span><span className="jc-key"><i style={{ background: "var(--bad, #F87171)" }} />Flaw seen</span></figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${js.length} tuck jumps. Heights ${js.map((j) => inches(j.h)).join(", ")} inches.`}>
      <line x1={P.l} x2={W - P.r} y1={H - P.b} y2={H - P.b} className="jc-grid" />
      {js.map((j, i) => { const h = (j.h / hi) * (H - P.t - P.b), x = P.l + i * bw + 3;
        return <g key={i}><title>{`Jump ${i + 1}: ${inches(j.h)} in${j.contact != null ? `, ${Math.round(j.contact * 1000)} ms on the floor after` : ""}${j.flags.length ? ` — ${j.flags.map((f) => NAMES[f] || f).join(", ")}` : " — clean"}`}</title>
          <path d={`M${x} ${H - P.b}V${H - P.b - h + 4}q0 -4 4 -4h${bw - 14}q4 0 4 4V${H - P.b}Z`} fill={SEQ_COLORS[0]} />
          {(i === best || i === 0 || i === js.length - 1) && <text x={x + (bw - 6) / 2} y={H - P.b - h - 6} textAnchor="middle" className="jc-ax">{inches(j.h)}″</text>}
          <text x={x + (bw - 6) / 2} y={H - P.b + 14} textAnchor="middle" className="jc-ax">{i + 1}</text>
          {j.flags.slice(0, 4).map((f, k) => <circle key={f} cx={x + (bw - 6) / 2 + (k - (Math.min(4, j.flags.length) - 1) / 2) * 9} cy={H - P.b + 27} r={3.2} fill="var(--bad, #F87171)"><title>{NAMES[f] || f}</title></circle>)}
        </g>; })}
    </svg>
  </figure>;
}

function MoveResults({ mv, canSave, saved, onSave }: { mv: MoveStats; canSave: boolean; saved: boolean; onSave: () => void }) {
  const best = mv.jumps.length ? Math.max(...mv.jumps.map((j) => j.height)) : null;
  const d = mv.path.length > 1 ? "M" + mv.path.map((p) => `${(p[0] * 20).toFixed(1)} ${(p[1] * 20).toFixed(1)}`).join("L") : "";
  return <div className="mo-results">
    <div className="mo-movegrid">
      <div className="mo-big"><b>{Math.round(mv.distance)}<small> m</small></b><span>Court covered · {Math.round(mv.distance * 3.281)} ft</span></div>
      <div className="mo-big"><b>{mv.top.toFixed(1)}<small> m/s</small></b><span>Top speed · {(mv.top * 2.237).toFixed(1)} mph</span></div>
      <div className="mo-big"><b>{mv.jumps.length}</b><span>Jumps{best != null ? ` · highest ${inches(best)} in` : ""}</span></div>
      <svg className="mo-path" viewBox="-10 -10 200 200" role="img" aria-label="Where the player moved on the half court">
                <rect x={0} y={0} width={180} height={180} className="mo-court" /><line x1={0} y1={60} x2={180} y2={60} className="mo-line" /><line x1={-6} y1={0} x2={186} y2={0} className="mo-net" />
        {d && <path d={d} className="mo-trail" />}
      </svg>
    </div>
    <div className="row">
      <button className="btn" onClick={() => { document.body.classList.add("print-motion"); const done = () => { document.body.classList.remove("print-motion"); window.removeEventListener("afterprint", done); }; window.addEventListener("afterprint", done); window.print(); setTimeout(done, 1500); }} title="A one-page report of this rep for the player, a parent or a trainer">Print report</button>
      {canSave ? <button className="btn primary" disabled={saved} onClick={onSave}>{saved ? "Saved" : "Save to their history"}</button> : <span className="small muted">Pick a player above to save this and track it over time.</span>}</div>
    <p className="keys">Beta. From one camera, feet are mapped onto the half court you tapped; when other players block them, the count pauses ({Math.round((100 * mv.lost) / Math.max(1, mv.seen + mv.lost))}% of this clip). Jump height is from hang time. Wearables measure every jump; this counts the ones the camera sees clearly.</p>
  </div>;
}

/** How a jump test is filed: the test, and the leg for a single-leg jump. */
const testKey = (res: Analysis) => res.test!.kind + (res.test!.leg ? "-" + res.test!.leg : "");

/** What can be tracked rep over rep: the saved number, how to show it, and which way is better. */
const TRENDS: { id: string; label: string; get: (r: MotionRep) => number | null | undefined; fmt: (v: number) => string; up: boolean }[] = [
  { id: "jump", label: "Jump height", get: (r) => r.jump, fmt: (v) => `${inches(v)} in`, up: true },
  { id: "score", label: "Mechanics", get: (r) => r.score, fmt: (v) => String(Math.round(v)), up: true },
  { id: "contact-height", label: "Contact height", get: (r) => r.m["contact-height"], fmt: feetInches, up: true },
  { id: "hand-speed", label: "Hand speed", get: (r) => r.m["hand-speed"], fmt: (v) => `${v.toFixed(1)} m/s`, up: true },
  { id: "approach", label: "Approach speed", get: (r) => r.m.approach, fmt: (v) => `${v.toFixed(1)} m/s`, up: true },
  { id: "ball-speed", label: "Ball speed", get: (r) => r.m["ball-speed"], fmt: (v) => `${Math.round(v * 2.237)} mph`, up: true },
  { id: "toss", label: "Toss height", get: (r) => r.m.toss, fmt: (v) => `${Math.round(v * 100)} cm`, up: false },
  { id: "arm-whip", label: "Arm whip", get: (r) => r.m["arm-whip"], fmt: (v) => `${Math.round(v)}°/s`, up: true },
  { id: "rsi", label: "Reactive strength", get: (r) => r.m.rsi ?? r.m["tj-rsi"], fmt: (v) => v.toFixed(2), up: true },
  { id: "gct", label: "Ground contact", get: (r) => r.m.gct, fmt: (v) => `${Math.round(v * 1000)} ms`, up: false },
  { id: "tj-score", label: "Tuck jump flaws", get: (r) => r.m["tj-score"], fmt: (v) => String(Math.round(v)), up: false },
  { id: "valgus", label: "Knee caving", get: (r) => r.m.valgus, fmt: (v) => `${Math.round(v)}°`, up: false },
  { id: "landing-screen", label: "Landing flags", get: (r) => r.m["landing-screen"], fmt: (v) => String(Math.round(v)), up: false },
];

function History({ reps, name }: { reps: MotionRep[]; name: string }) {
  const TESTS: Record<string, string> = { cmj: "Jump", drop: "Drop jump", tuck: "Tuck jumps", "cmj-L": "Left-leg jump", "cmj-R": "Right-leg jump" };
  const label = (s: string) => { const [k, t] = s.split(":"); return t ? TESTS[t] || t : k === "move" ? "Movement" : k === "sensor" ? "Jump sensor" : SKILLS.find((x) => x[0] === k)?.[1] || k; };
  const key = (r: MotionRep) => r.skill + (r.test ? ":" + r.test : "");
  const avail = TRENDS.filter((tr) => reps.filter((r) => tr.get(r) != null).length >= 2);
  const [pick, setPick] = useState(avail[0]?.id || "jump"), tr = avail.find((x) => x.id === pick) || avail[0];
  const [hover, setHover] = useState<number | null>(null), [only, setOnly] = useState<string | null>(null);
  // a tuck jump and a spike approach aren't the same jump: compare like with like, one skill at a time
  const withIt = tr ? reps.filter((r) => tr.get(r) != null) : [], skills = [...new Set(withIt.map(key))];
  const sk = only && skills.includes(only) ? only : withIt[0] ? key(withIt[0]) : undefined;
  const pts = withIt.filter((r) => key(r) === sk).slice(0, 20).reverse();
  const W = 560, H = 150, P = { l: 12, r: 12, t: 26, b: 22 };
  const vs = pts.map((r) => tr!.get(r)!), hi = Math.max(...vs), lo = Math.min(...vs), span = hi - lo || Math.abs(hi) * 0.1 || 1;
  const X = (i: number) => (pts.length > 1 ? P.l + (i * (W - P.l - P.r)) / (pts.length - 1) : W / 2), Y = (v: number) => P.t + (1 - (v - lo + span * 0.1) / (span * 1.2)) * (H - P.t - P.b);
  const bestI = vs.length ? vs.indexOf(tr!.up ? hi : lo) : -1, last = vs.length - 1, hv = hover ?? last;
  const sr = skillRatings(reps), streak = weekStreak(reps, todayISO());
  return <Card title={`${name}'s progress`}>
    {sr.skills.length > 0 && <div className="mo-skills" aria-label="Skill ratings">
      <div className="mo-skill all"><span className="small muted">Overall</span><b>{sr.overall}</b><span className="small muted">{streak >= 2 ? `${streak} weeks in a row` : `${reps.length} rep${reps.length === 1 ? "" : "s"} saved`}</span></div>
      {sr.skills.map((x) => <div key={x.skill} className="mo-skill"><span className="small muted">{SKILLS.find((k) => k[0] === x.skill)?.[1]}</span><b>{x.score}</b>
        <span className={"small " + (x.change == null ? "muted" : x.change >= 0 ? "up" : "down")}>{x.change == null ? "1 rep" : x.change === 0 ? "Same as last" : `${x.change > 0 ? "+" : "−"}${Math.abs(x.change)} vs last`}{x.best > x.score ? ` · best ${x.best}` : ""}</span></div>)}
    </div>}
    {sr.skills.length > 0 && <p className="keys" style={{ margin: "4px 0 12px" }}>Each rating is the mechanics score of the latest saved rep of that skill (out of 100), measured the same way every time.</p>}
    {avail.length > 0 && tr && <>
      <div className="mo-trend-pick" role="group" aria-label="What to track">{avail.map((x) => <button key={x.id} className="btn sm ghost" aria-pressed={x.id === tr.id} onClick={() => { setPick(x.id); setHover(null); }}>{x.label}</button>)}</div>
      {skills.length > 1 && <div className="mo-trend-pick" role="group" aria-label="Which skill">{skills.map((k) => <button key={k} className="btn sm ghost" aria-pressed={k === sk} onClick={() => { setOnly(k); setHover(null); }}>{label(k)}</button>)}</div>}
      {pts.length < 2 ? <p className="small muted">Only one {label(sk || "").toLowerCase()} rep has this so far. Save another to see the trend.</p> : <>
      <div className="mo-trend-sum">
        <div><span className="small muted">Latest</span><b>{tr.fmt(vs[last])}</b></div>
        <div><span className="small muted">Best</span><b>{tr.fmt(vs[bestI])}</b><span className="small muted">{pts[bestI].at}</span></div>
        {tr.id === "toss" ? (() => { // a toss is about sameness: the spread from serve to serve
          const mean = vs.reduce((a, b) => a + b, 0) / vs.length, sd = Math.sqrt(vs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, vs.length - 1));
          return <div><span className="small muted">Consistency</span><b className={sd <= 0.1 ? "up" : "down"}>±{Math.round(sd * 100)} cm</b><span className="small muted">{sd <= 0.1 ? "A steady toss" : "Work on the same toss every time"}, over {pts.length} serves</span></div>;
        })() :
        <div><span className="small muted">Since first</span><b className={(vs[last] - vs[0]) * (tr.up ? 1 : -1) >= 0 ? "up" : "down"}>{vs[last] === vs[0] ? "Same" : `${vs[last] > vs[0] ? "+" : "−"}${tr.fmt(Math.abs(vs[last] - vs[0]))}`}</b><span className="small muted">over {pts.length} reps</span></div>}
      </div>
      <svg className="mo-trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${tr.label} over the last ${pts.length} reps, from ${tr.fmt(vs[0])} to ${tr.fmt(vs[last])}; best ${tr.fmt(vs[bestI])}.`}
        onPointerMove={(e) => { const b = (e.currentTarget as SVGSVGElement).getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * W; let k = 0; for (let i = 1; i < pts.length; i++) if (Math.abs(X(i) - x) < Math.abs(X(k) - x)) k = i; setHover(k); }} onPointerLeave={() => setHover(null)}>
        <line x1={P.l} x2={W - P.r} y1={Y(vs[bestI])} y2={Y(vs[bestI])} className="jc-grid" strokeDasharray="3 4" />
        <text x={P.l} y={Y(vs[bestI]) - 5} className="jc-ax">Best {tr.fmt(vs[bestI])}</text>
        {pts.length > 1 && <path d={"M" + vs.map((v, i) => `${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join("L")} className="mo-trend-ln" />}
        <line x1={X(hv)} x2={X(hv)} y1={P.t - 4} y2={H - P.b} className="jc-now" />
        {vs.map((v, i) => <circle key={i} cx={X(i)} cy={Y(v)} r={i === hv ? 6 : 4} className={i === bestI ? "best" : ""} />)}
        <text x={Math.min(W - 90, Math.max(P.l + 40, X(hv)))} y={14} textAnchor="middle" className="jc-ax mo-trend-tip">{pts[hv].at} · {label(key(pts[hv]))} · {tr.fmt(vs[hv])}</text>
        <text x={P.l} y={H - 6} className="jc-ax">{pts[0].at}</text><text x={W - P.r} y={H - 6} textAnchor="end" className="jc-ax">{pts[last].at}</text>
      </svg></>}
    </>}
    {(() => { // limb symmetry: her weaker leg's best single-leg jump as a share of the stronger leg's
      const best = (t: string) => Math.max(0, ...reps.filter((r) => r.test === t && r.jump != null).map((r) => r.jump!)), l = best("cmj-L"), r = best("cmj-R");
      if (!l && !r) return null;
      const lsi = l && r ? Math.round((Math.min(l, r) / Math.max(l, r)) * 100) : null;
      return <div className="mo-lsi"><div><span className="small muted">Left leg</span><b>{l ? `${inches(l)} in` : "—"}</b></div><div><span className="small muted">Right leg</span><b>{r ? `${inches(r)} in` : "—"}</b></div>
        <div><span className="small muted">Limb symmetry</span><b className={lsi == null ? "" : lsi >= 90 ? "up" : "down"}>{lsi != null ? `${lsi}%` : "—"}</b><span className="small muted">{lsi == null ? `Film a ${l ? "right" : "left"}-leg jump to compare` : lsi >= 90 ? "90% or better: even" : `${l < r ? "Left" : "Right"} leg is behind; the usual return-to-play mark is 90%`}</span></div></div>;
    })()}
    <div className="tbl"><table><thead><tr><th className="l">Date</th><th className="l">What</th><th>Jump</th><th>Score</th><th>Jumps</th><th>Distance</th></tr></thead>
      <tbody>{reps.slice(0, 15).map((r) => <tr key={r.id}><td className="l">{r.at}</td><td className="l">{label(key(r))}</td><td>{r.jump != null ? inches(r.jump) + " in" : "—"}</td><td>{r.score ?? "—"}</td><td>{r.jumps ?? "—"}</td><td>{r.dist != null ? Math.round(r.dist) + " m" : "—"}</td></tr>)}</tbody></table></div>
  </Card>;
}

export default MotionPage;
