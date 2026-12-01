/** Motion lab: film one rep and see the mechanics (like the pitching apps, for every volleyball skill), or film a
 * stretch of play from a tripod and see how far and fast a player moved and how often she jumped. Pose finding runs
 * on this device; only the numbers are saved to the player. */
import { ChangeEvent, PointerEvent as RPointerEvent, useEffect, useRef, useState } from "react";
import { activePlayers, patch, player, playerName, todayISO, uid } from "../../data/store";
import type { MotionRep } from "../../data/model";
import { analyze, Analysis, BONES, heightMeters, inches, PoseFrame, Pt, Skill, SKILLS, View } from "../../motion/mechanics";
import { follow, homography, movement, MFrame, MoveStats } from "../../motion/movement";
import { PoseSource, readPoses, testSource, videoSource } from "../../motion/pose";
import { Card, Seg } from "../../ui/kit";

type Mode = "technique" | "move";
const TIPS: Record<Skill | "move", string> = {
  attack: "From the side, level with the hitter, about 6 m away. Whole body in frame from the approach to the landing.",
  serve: "From the side of the server, whole body in frame, from the toss to the follow-through.",
  block: "From the side or from behind the blocker's antenna. Feet in frame for the takeoff and landing.",
  set: "From the side of the setter, whole body in frame, from before the ball arrives until it leaves the hands.",
  pass: "From the side of the passer, whole body in frame, from the serve contact until the pass is away.",
  move: "Tripod, high and behind the end line, with one whole half of the court in view. Any length of rally or drill.",
};

export function MotionPage() {
  const [mode, setMode] = useState<Mode>("technique");
  const [who, setWho] = useState(""), [skill, setSkill] = useState<Skill>("attack"), [view, setView] = useState<View>("side");
  const [url, setUrl] = useState<string | null>(null), [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState<number | null>(null), [err, setErr] = useState("");
  const [frames, setFrames] = useState<PoseFrame[] | null>(null), [mframes, setMframes] = useState<MFrame[] | null>(null);
  const [res, setRes] = useState<Analysis | null>(null), [mv, setMv] = useState<MoveStats | null>(null), [track, setTrack] = useState<((Pt | null)[] | null)[] | null>(null);
  const [dims, setDims] = useState<[number, number]>([16, 9]);
  const [corners, setCorners] = useState<[number, number][]>([]), [tap, setTap] = useState<[number, number] | null>(null), [tapT, setTapT] = useState(0);
  const [saved, setSaved] = useState(false);
  const vid = useRef<HTMLVideoElement>(null), stopRef = useRef(false);
  const ps = activePlayers(), p = player(who);

  const reset = () => { setFrames(null); setMframes(null); setRes(null); setMv(null); setTrack(null); setErr(""); setCorners([]); setTap(null); setSaved(false); };
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  const pick = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; if (url) URL.revokeObjectURL(url); reset(); setDemo(false); setUrl(URL.createObjectURL(f)); };
  const tryDemo = () => { if (url) URL.revokeObjectURL(url); setUrl(null); reset(); setDemo(true); setDims([3200, 1100]); if (mode === "technique") setSkill(skill === "pass" ? "pass" : "attack"); };

  const source = async (num: number): Promise<PoseSource> => (demo ? testSource(skill === "pass" && mode === "technique" ? "pass" : "attack", num) : videoSource(vid.current!, num));
  const run = async () => {
    setErr(""); setBusy(0); stopRef.current = false;
    try {
      const src = await source(mode === "move" ? 4 : 1); setDims([src.w, src.h]);
      const fps = mode === "move" ? 15 : src.duration <= 8 ? 60 : 30;
      if (mode === "technique" && src.duration > 20) { setErr("That clip is long. Trim it to the one rep (a few seconds) and try again."); setBusy(null); return; }
      const raw = await readPoses(src, { fps, onProgress: (f) => setBusy(f), stop: () => stopRef.current });
      if (mode === "technique") {
        const fr: PoseFrame[] = raw.map((r) => ({ t: r.t, k: r.poses[0] || [] }));
        setFrames(fr); setRes(analyze(fr, skill, { heightM: heightMeters(p?.height), view }));
      } else setMframes(raw);
    } catch (e: any) {
      setErr("Couldn't load the body tracking on this device" + (e?.message ? ` (${String(e.message).slice(0, 80)})` : "") + ". Try Chrome or Safari, on Wi-Fi the first time.");
    }
    setBusy(null);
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
      ? { id: uid("mo"), at: todayISO(), skill, score: res.score, jump: res.jump, m: Object.fromEntries(res.metrics.map((m) => [m.id, m.value])) }
      : { id: uid("mo"), at: todayISO(), skill: "move", score: null, jump: mv && mv.jumps.length ? Math.max(...mv.jumps.map((j) => j.height)) : null, m: {}, dist: mv?.distance, top: mv?.top, jumps: mv?.jumps.length };
    patch("players", p.id, { motion: [rep, ...(p.motion || [])].slice(0, 60) });
    setSaved(true);
  };
  const prev = p && mode === "technique" ? (p.motion || []).find((r) => r.skill === skill) : null;

  return <div className="page motion">
    <div className="page-hd"><h1>Motion lab</h1><Seg value={mode} onChange={(v) => { setMode(v); reset(); }} options={[["technique", "Technique"], ["move", "Movement"]]} label="What to measure" /></div>
    <p className="muted mo-lead">{mode === "technique" ? "Film one rep on a phone and see it broken down like a pro lab would: the phases, the angles, the jump, and what to fix first." : "Film a rally or drill from a tripod and see how far a player moved, how fast, and how many times she jumped."} The video stays on this device; only the numbers are saved.</p>

    <div className="grid2 mo-grid">
      <Card title="1. The rep">
        <div className="stack">
          <label className="field"><span className="label">Player</span>
            <select className="input" value={who} onChange={(e) => { setWho(e.target.value); setSaved(false); }} aria-label="Player">
              <option value="">Anyone (don't save)</option>{ps.map((x) => <option key={x.id} value={x.id}>{playerName(x.id)}</option>)}
            </select></label>
          {mode === "technique" && <>
            <div><div className="label">Skill</div><Seg value={skill} onChange={(v) => { setSkill(v); if (frames) setRes(analyze(frames, v, { heightM: heightMeters(p?.height), view })); }} options={SKILLS} label="Skill" /></div>
            <div><div className="label">Camera</div><Seg value={view} onChange={(v) => { setView(v); if (frames) setRes(analyze(frames, skill, { heightM: heightMeters(p?.height), view: v })); }} options={[["side", "From the side"], ["front", "From the front"]]} label="Camera" /></div>
          </>}
          <p className="small muted mo-tip">{TIPS[mode === "move" ? "move" : skill]} {mode === "technique" ? "Slow motion (120 or 240 fps) makes the numbers sharper." : ""}</p>
          <div className="row">
            <label className="btn primary mo-file">Choose or film a video<input type="file" accept="video/*" onChange={pick} aria-label="Choose or film a video" /></label>
            <button className="btn" onClick={tryDemo}>Try a sample rep</button>
          </div>
          {p && !heightMeters(p.height) && mode === "technique" && <p className="small muted">Add {p.first || "her"} height on the Team page so speeds and reach are scaled to her.</p>}
        </div>
      </Card>

      <Card title={mode === "move" && (url || demo) && mframes && (corners.length < 4 || !tap) ? (corners.length < 4 ? `2. Tap the ${["left net corner", "right net corner", "right back corner", "left back corner"][corners.length]}` : "2. Tap the player") : "2. Watch it back"} className="mo-view">
        {!url && !demo ? <p className="empty">Choose a video, or try the sample rep to see how it works.</p> : <>
          <Viewer url={url} vid={vid} dims={dims} frames={mode === "technique" ? frames : null} mframes={mframes} track={track} res={res}
            onTap={mode === "move" && mframes && (corners.length < 4 || !tap) ? (x, y, at) => { if (corners.length < 4) setCorners([...corners, [x, y]]); else { setTapT(at); setTap([x, y]); } } : undefined} corners={corners} tapAt={tap} onDims={setDims} />
          {busy == null && !frames && !mframes && <button className="btn primary" onClick={run}>{mode === "technique" ? "Analyze the rep" : "Find the players"}</button>}
          {busy != null && <div className="mo-busy" role="status"><div className="mo-bar"><i style={{ width: Math.round(busy * 100) + "%" }} /></div><span>{busy === 0 ? "Loading body tracking…" : `Finding the body, frame by frame… ${Math.round(busy * 100)}%`}</span><button className="btn sm ghost" onClick={() => { stopRef.current = true; }}>Stop</button></div>}
          {mode === "move" && mframes && corners.length > 0 && <button className="linkish small" onClick={() => { setCorners([]); setTap(null); setMv(null); setTrack(null); }}>Start the taps over</button>}
        </>}
        {err && <p className="banner warn" role="alert">{err}</p>}
      </Card>
    </div>

    {mode === "technique" && res && (res.ok ? <Results res={res} prev={prev || null} canSave={!!p} saved={saved} onSave={saveRep} name={p?.first || ""} /> : <p className="banner warn" role="alert">{res.reason}</p>)}
    {mode === "move" && mv && (mv.ok ? <MoveResults mv={mv} canSave={!!p} saved={saved} onSave={saveRep} /> : <p className="banner warn" role="alert">{mv.reason}</p>)}
    {p && (p.motion || []).length > 0 && <History reps={p.motion!} name={playerName(p.id)} />}
  </div>;
}

/** The video (or the sample athlete) with the skeleton drawn over it, a scrubber and the phase markers. */
function Viewer({ url, vid, dims, frames, mframes, track, res, onTap, corners, tapAt, onDims }: {
  url: string | null; vid: { current: HTMLVideoElement | null }; dims: [number, number]; frames: PoseFrame[] | null; mframes: MFrame[] | null; track: ((Pt | null)[] | null)[] | null; res: Analysis | null;
  onTap?: (x: number, y: number, t: number) => void; corners: [number, number][]; tapAt: [number, number] | null; onDims: (d: [number, number]) => void;
}) {
  const cv = useRef<HTMLCanvasElement>(null), [t, setT] = useState(0), [play, setPlay] = useState(false), [slow, setSlow] = useState(true);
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
    const skel = (pts: (Pt | null)[], main: boolean) => {
      x.lineCap = "round"; x.lineJoin = "round";
      for (const [a, b] of BONES) {
        const p = pts[a], q = pts[b]; if (!p || !q || (p[2] ?? 1) < 0.3 || (q[2] ?? 1) < 0.3) continue;
        const hot = main && hand.includes(a) && hand.includes(b);
        x.strokeStyle = main ? (hot ? "#FFC23D" : "#9BD3FF") : "rgba(255,255,255,.35)"; x.lineWidth = main ? lw * (hot ? 1.3 : 1) : lw * 0.6;
        x.shadowColor = hot ? "#FFC23D" : "#4F8FF0"; x.shadowBlur = main ? 14 * dpr : 0;
        x.beginPath(); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.stroke();
      }
      x.shadowBlur = 0;
      if (main) for (const j of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) { const p = pts[j]; if (!p || (p[2] ?? 1) < 0.3) continue; x.fillStyle = "#fff"; x.beginPath(); x.arc(p[0], p[1], lw * 0.9, 0, 7); x.fill(); }
    };
    if (frames) { const i = near(frames, at); if (i >= 0) skel(frames[i].k, true); }
    if (mframes) { const i = near(mframes, at); if (i >= 0) { const me = track?.[i]; for (const k of mframes[i].poses) skel(k, k === me); } }
    // corner and player taps
    x.font = `700 ${14 * dpr / k}px sans-serif`;
    corners.forEach((p, i) => { x.fillStyle = "#FFC23D"; x.beginPath(); x.arc(p[0], p[1], 7 * dpr / k, 0, 7); x.fill(); x.fillStyle = "#05060A"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(String(i + 1), p[0], p[1]); });
    if (corners.length === 4) { x.strokeStyle = "rgba(255,194,61,.8)"; x.lineWidth = 2 * dpr / k; x.beginPath(); corners.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); x.stroke(); }
    if (tapAt) { x.strokeStyle = "#34D399"; x.lineWidth = 3 * dpr / k; x.beginPath(); x.arc(tapAt[0], tapAt[1], 16 * dpr / k, 0, 7); x.stroke(); }
  };
  useEffect(() => { draw(t); });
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
  const step = (d: number) => { setPlay(false); const fs: { t: number }[] | null = frames || mframes; if (fs?.length) { const i = Math.max(0, Math.min(fs.length - 1, near(fs, t) + d)); seekTo(fs[i].t); } };
  const tapIt = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!onTap || !cv.current) return; const r = cv.current.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const k = Math.min((r.width * dpr) / dims[0], (r.height * dpr) / dims[1]), ox = (r.width * dpr - dims[0] * k) / 2, oy = (r.height * dpr - dims[1] * k) / 2;
    onTap(((e.clientX - r.left) * dpr - ox) / k, ((e.clientY - r.top) * dpr - oy) / k, t);
  };
  return <div className="mo-viewer">
    <div className="mo-stage" style={{ aspectRatio: `${dims[0]} / ${dims[1]}` }}>
      {url && <video ref={vid} src={url} playsInline muted preload="auto" onLoadedMetadata={(e) => onDims([e.currentTarget.videoWidth || 16, e.currentTarget.videoHeight || 9])} onEnded={() => setPlay(false)} />}
      <canvas ref={cv} onPointerDown={tapIt} className={onTap ? "tapping" : ""} aria-label={onTap ? "Tap on the video" : "Body tracking"} />
    </div>
    {(frames || mframes) && <>
      <div className="mo-scrub">
        <button className="btn sm" onClick={() => setPlay(!play)} aria-label={play ? "Pause" : "Play"}>{play ? "Pause" : "Play"}</button>
        <button className="btn sm ghost" onClick={() => step(-1)} aria-label="Back one frame">‹</button>
        <input type="range" min={0} max={dur || 1} step={0.001} value={t} onChange={(e) => { setPlay(false); seekTo(+e.target.value); }} aria-label="Time" />
        <button className="btn sm ghost" onClick={() => step(1)} aria-label="Forward one frame">›</button>
        <button className="btn sm ghost" aria-pressed={slow} onClick={() => setSlow(!slow)}>Slow</button>
      </div>
      {res?.ok && <>
        <div className="mo-ticks" aria-hidden="true">{res.phases.map((ph) => <i key={ph.id} style={{ left: `${(100 * ph.t) / (dur || 1)}%` }} />)}</div>
        <div className="mo-phases" role="group" aria-label="Jump to a phase">{res.phases.map((ph) => <button key={ph.id} className="mo-ph" aria-pressed={Math.abs(ph.t - t) < 0.02} onClick={() => { setPlay(false); seekTo(ph.t); }}>{ph.label}</button>)}</div>
      </>}
    </>}
  </div>;
}

const STATUS: Record<string, string> = { good: "Good", ok: "Close", work: "Work on it", info: "" };

function Results({ res, prev, canSave, saved, onSave, name }: { res: Analysis; prev: MotionRep | null; canSave: boolean; saved: boolean; onSave: () => void; name: string }) {
  const graded = res.metrics.filter((m) => m.status !== "info"), info = res.metrics.filter((m) => m.status === "info" && m.value != null);
  const delta = (id: string, v: number | null) => { const pv = prev?.m[id]; if (pv == null || v == null) return null; const d = v - pv; return Math.abs(d) < 1e-6 ? null : d; };
  return <div className="mo-results">
    <div className="mo-hero">
      {res.score != null && <div className="mo-score" style={{ ["--s" as any]: res.score }}><b>{res.score}</b><span>Mechanics</span></div>}
      {res.jump != null && <div className="mo-big"><b>{inches(res.jump)}<small> in</small></b><span>Jump height · {Math.round(res.jump * 100)} cm · {res.flight!.toFixed(2)} s in the air</span>
        {prev?.jump != null && <em className={res.jump >= prev.jump ? "up" : "down"}>{res.jump >= prev.jump ? "+" : "−"}{Math.abs(inches(res.jump) - inches(prev.jump))} in vs last saved</em>}</div>}
      {res.cues.length > 0 && <div className="mo-fix"><h3>Fix first</h3><ol>{res.cues.map((c, i) => <li key={i}>{c}</li>)}</ol></div>}
      {res.cues.length === 0 && <div className="mo-fix"><h3>Clean rep</h3><p className="small">Everything measured is in range. Save it as a reference to compare later reps against.</p></div>}
    </div>
    <div className="mo-metrics">{graded.map((m) => <div key={m.id} className={"mo-m " + m.status}>
      <div className="mo-m-hd"><span>{m.label}</span><i>{STATUS[m.status]}</i></div>
      <b>{m.text}</b>
      <span className="small muted">Target: {m.target}{(() => { const d = delta(m.id, m.value); return d != null ? ` · ${d > 0 ? "+" : "−"}${Math.abs(d) < 1 ? Math.abs(d).toFixed(2) : Math.round(Math.abs(d))} vs last` : ""; })()}</span>
      {m.status !== "good" && <p className="small">{m.cue}</p>}
    </div>)}</div>
    {info.length > 0 && <div className="mo-info">{info.filter((m) => m.id !== "jump").map((m) => <div key={m.id}><span className="small muted">{m.label}</span><b>{m.text}</b><span className="small muted">{m.cue}</span></div>)}</div>}
    <div className="row">{canSave ? <button className="btn primary" disabled={saved} onClick={onSave}>{saved ? `Saved to ${name || "her"} history` : `Save to ${name || "the player"}'s history`}</button> : <span className="small muted">Pick a player above to save this rep and track it over time.</span>}</div>
    <p className="keys">Measured from the video with a body-tracking model, {res.view === "side" ? "side view" : "front view"}, {res.hand === "L" ? "left" : "right"} hand. Jump height comes from hang time; speeds and reach are scaled from the player's height. Use it to compare reps and track progress, alongside your own eye.</p>
  </div>;
}

function MoveResults({ mv, canSave, saved, onSave }: { mv: MoveStats; canSave: boolean; saved: boolean; onSave: () => void }) {
  const best = mv.jumps.length ? Math.max(...mv.jumps.map((j) => j.height)) : null;
  const d = mv.path.length > 1 ? "M" + mv.path.map((p) => `${(p[0] * 20).toFixed(1)} ${(p[1] * 20).toFixed(1)}`).join("L") : "";
  return <div className="mo-results">
    <div className="mo-movegrid">
      <div className="mo-big"><b>{Math.round(mv.distance)}<small> m</small></b><span>Court covered · {Math.round(mv.distance * 3.281)} ft</span></div>
      <div className="mo-big"><b>{mv.top.toFixed(1)}<small> m/s</small></b><span>Top speed · {(mv.top * 2.237).toFixed(1)} mph</span></div>
      <div className="mo-big"><b>{mv.jumps.length}</b><span>Jumps{best != null ? ` · highest ${inches(best)} in` : ""}</span></div>
      <svg className="mo-path" viewBox="-10 -10 200 200" role="img" aria-label="Where she moved on the half court">
        <defs><linearGradient id="mo-pg" x1="0" x2="1"><stop offset="0" stopColor="#4F8FF0" /><stop offset="1" stopColor="#9BD3FF" /></linearGradient></defs>
        <rect x={0} y={0} width={180} height={180} className="mo-court" /><line x1={0} y1={60} x2={180} y2={60} className="mo-line" /><line x1={-6} y1={0} x2={186} y2={0} className="mo-net" />
        {d && <path d={d} className="mo-trail" stroke="url(#mo-pg)" />}
      </svg>
    </div>
    <div className="row">{canSave ? <button className="btn primary" disabled={saved} onClick={onSave}>{saved ? "Saved" : "Save to her history"}</button> : <span className="small muted">Pick a player above to save this and track it over time.</span>}</div>
    <p className="keys">Beta. From one camera, feet are mapped onto the half court you tapped; when other players block her, the count pauses ({Math.round((100 * mv.lost) / Math.max(1, mv.seen + mv.lost))}% of this clip). Jump height is from hang time. Wearables measure every jump; this counts the ones the camera sees clearly.</p>
  </div>;
}

function History({ reps, name }: { reps: MotionRep[]; name: string }) {
  const jumps = reps.filter((r) => r.jump != null).slice(0, 12).reverse();
  const hi = Math.max(...jumps.map((r) => r.jump!), 0.01), lo = Math.min(...jumps.map((r) => r.jump!));
  const pts = jumps.map((r, i) => [jumps.length > 1 ? (i * 280) / (jumps.length - 1) + 10 : 150, 70 - ((r.jump! - lo) / Math.max(0.02, hi - lo)) * 50] as const);
  const label = (s: string) => (s === "move" ? "Movement" : SKILLS.find((x) => x[0] === s)?.[1] || s);
  return <Card title={`${name}'s reps`}>
    {jumps.length > 1 && <svg className="mo-trend" viewBox="0 0 300 80" role="img" aria-label={`Jump height over the last ${jumps.length} reps, from ${inches(jumps[0].jump!)} to ${inches(jumps[jumps.length - 1].jump!)} inches`}>
      <path d={`M${pts.map((p) => p.join(" ")).join("L")}L${pts[pts.length - 1][0]} 78L${pts[0][0]} 78Z`} className="spark-area" />
      <path d={"M" + pts.map((p) => p.join(" ")).join("L")} className="mo-trend-ln" />
      {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={3.5} />)}
    </svg>}
    <div className="tbl"><table><thead><tr><th className="l">Date</th><th className="l">What</th><th>Jump</th><th>Score</th><th>Distance</th></tr></thead>
      <tbody>{reps.slice(0, 15).map((r) => <tr key={r.id}><td className="l">{r.at}</td><td className="l">{label(r.skill)}</td><td>{r.jump != null ? inches(r.jump) + " in" : "—"}</td><td>{r.score ?? "—"}</td><td>{r.dist != null ? Math.round(r.dist) + " m" : "—"}</td></tr>)}</tbody></table></div>
  </Card>;
}

export default MotionPage;
