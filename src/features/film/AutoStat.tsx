/** Film Room's AI stats: FloorCall reads the film (src/film/auto) and drafts the match's stats; the coach checks
 * them, names who made each play, and adds them. The film is read on this device; only "Name players from jersey numbers" sends cut-out pictures of our players to Claude. */
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { Match } from "../../data/model";
import { activePlayers, get, logsOf, patch, save, toast, useVersion } from "../../data/store";
import { download, Seg } from "../../ui/kit";
import { ACTIONS, ActionCode } from "../../sports/volleyball/actions";
import { readFilm, FilmRead } from "../../film/auto/run";
import { draftPlays, scoringTouch, setsOf, toAppCourt, toEvents } from "../../film/auto/toEvents";
import type { Half } from "../../film/auto/rally";
import { cameraFromCorners, rallySpeeds } from "../../film/auto/speed";
import { movesOf } from "../../film/auto/moves";
import { homography } from "../../motion/movement";
const round1 = (x: number) => Math.round(x * 10) / 10;
import { PER_SHEET, SHEETS_PER_ASK, readJerseys, shotsFor, voteNumbers } from "../../film/auto/jerseys";
import { seekVideo } from "../../motion/pose";
import { aiAvailable, askJson } from "../../ai/client";

const ORDER = ["near left", "near right", "far right", "far left"];
const TEAM_CODES = new Set<ActionCode>(["OK", "OA", "OE", "TP", "UP"]);
const clock = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60); return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(x).padStart(2, "0"); };
const SKILL: Record<string, string> = { serve: "serve", receive: "pass", set: "set", attack: "attack", block: "block", dig: "dig", over: "over" };

interface Kept { read: FilmRead | null; who: Record<string, string>; drop: Set<number> }
const KEPT = new Map<string, Kept>();

export function AutoStat({ m, vid, onSeek }: { m: Match; vid: { current: HTMLVideoElement | null }; onSeek: (t: number) => void }) {
  useVersion();
  const court = m.autoCourt, rallies = m.rallies || [];
  const [shot, setShot] = useState<string | null>(null), [dims, setDims] = useState<[number, number]>([1920, 1080]), [taps, setTaps] = useState<[number, number][]>(court?.corners || []);
  const [us1, setUs1] = useState<Half>(court?.us || "near");
  const [busy, setBusy] = useState<{ f: number; msg: string } | null>(null), stop = useRef(false), [err, setErr] = useState("");
  // the read (and the names picked) survive switching tabs while the app is open
  const kept = KEPT.get(m.id);
  const [read, setRead0] = useState<FilmRead | null>(kept?.read || null), [who, setWho0] = useState<Record<string, string>>(kept?.who || {}), [drop, setDrop0] = useState<Set<number>>(kept?.drop || new Set());
  const keep = (p: Partial<Kept>) => KEPT.set(m.id, { read, who, drop, ...KEPT.get(m.id), ...p });
  const setRead = (r: FilmRead | null) => { keep({ read: r }); setRead0(r); };
  const setWho = (f: (w: Record<string, string>) => Record<string, string>) => setWho0((w) => { const n = f(w); keep({ who: n }); return n; });
  const setDrop = (f: (d: Set<number>) => Set<number>) => setDrop0((d) => { const n = f(d); keep({ drop: n }); return n; });
  const players = activePlayers(m.teamId);
  const grab = () => {
    const v = vid.current; if (!v || !v.videoWidth) { setErr("Load the video first."); return; }
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d")!.drawImage(v, 0, 0);
    try { setShot(c.toDataURL("image/jpeg", 0.7)); } catch { setShot(""); } // a video from another site can't be copied; taps still work on a blank
    setDims([v.videoWidth, v.videoHeight]); setTaps([]); setErr("");
  };
  const tap = (e: MouseEvent<HTMLDivElement>) => {
    if (taps.length >= 4) return;
    const r = e.currentTarget.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * dims[0], y = ((e.clientY - r.top) / r.height) * dims[1];
    const next = [...taps, [Math.round(x), Math.round(y)] as [number, number]]; setTaps(next);
    if (next.length === 4) { patch("matches", m.id, { autoCourt: { corners: next, us: us1 } }); setShot(null); }
  };
  type How = "rallies" | "here" | "whole";
  const windows = (how: How) => {
    const v = vid.current!, t = v?.currentTime || 0;
    if (how === "whole") return [{ start: 0, end: v.duration || 0 }];
    if (how === "here" || !rallies.length) return [{ start: t, end: Math.min(v.duration || t + 180, t + 180) }];
    return rallies.map((r) => ({ start: Math.max(0, r.start - 1.5), end: r.end + 0.5 }));
  };
  const run = async (how: How) => {
    const fromHere = how === "here";
    if (!court || !vid.current) return;
    setErr(""); setRead(null); setWho(() => ({})); setDrop(() => new Set()); stop.current = false; setBusy({ f: 0, msg: "loading the detector" });
    try {
      const r = await readFilm(vid.current, court.corners, windows(how), { hits: get("matches", m.id)?.hits, scout: how === "whole", onProgress: (f, msg) => setBusy({ f, msg }), stop: () => stop.current });
      setRead(r);
      // no whistle to go by: the rallies the ball showed become the film's rallies (skip dead time, rally clips)
      if (how === "whole" && !rallies.length && r.rallies.length) patch("matches", m.id, { rallies: r.rallies.map((x) => ({ start: Math.max(0, +(x.start - 1).toFixed(1)), end: +(x.end + 1).toFixed(1) })) });
      // keep every touch on the match: the clip maker works from these (no sound needed)
      // the camera, from the court's corners: what ball speeds are measured with
      const cam = cameraFromCorners(r.corners || court.corners, r.w, r.h);
      const S = setsOf(r.rallies, court.us), keep = fromHere ? (m.touches || []).filter((x) => x.t < r.rallies[0]?.start - 1 || x.t > (r.rallies[r.rallies.length - 1]?.end ?? 0) + 1) : [];
      const touches = keep.concat(r.rallies.flatMap((ra, ri) => { const w = scoringTouch(ra), sp = cam ? rallySpeeds(ra, cam, 1 / (r.fps || 20)) : null; return ra.touches.map((t, ti) => ({ t, ti })).filter(({ t }) => t.skill).map(({ t, ti }) => { const v = sp?.get(ti); return { t: Math.round(t.t * 100) / 100, s: t.skill!, h: t.half ? (t.half === S[ri].us ? "us" as const : "them" as const) : null, r: ri, n: S[ri].set, ...(t.at ? { c: toAppCourt(t.at, S[ri].us) } : {}), ...(t.track != null ? { k: t.track } : {}), ...(ti === w ? { w: true as const } : {}), ...(v ? { v: [round1(v.v), round1(v.lo), round1(v.hi)] as [number, number, number] } : {}) }; }); })).sort((a, b) => a.t - b.t);
      patch("matches", m.id, { touches });
    }
    catch (e: any) { setErr(e?.message || "Couldn't read the film on this device."); }
    setBusy(null);
  };
  const drafts = useMemo(() => (read ? draftPlays(read.rallies, court?.us || us1) : []), [read, court?.us, us1]);
  // court covered: each named player's tracks in this read, kept on the match (the read itself isn't saved)
  useEffect(() => {
    if (!read || !court) return;
    const hm = homography(read.corners || court.corners, [[0, 0], [9, 0], [9, 18], [0, 18]]); if (!hm) return;
    const own = new Map<string, string>(), cur = get("matches", m.id);
    for (const x of cur?.touches || []) if (x.p && x.k != null) own.set(`${x.r}:${x.k}`, x.p);
    drafts.forEach((d, ri) => d.plays.forEach((p, pi) => { const pid = who[`${ri}:${pi}`]; if (pid && p.track != null) own.set(`${ri}:${p.track}`, pid); }));
    if (!own.size) return;
    const S = setsOf(read.rallies, court.us), mv = movesOf(read.rallies, hm, (ri, k) => own.get(`${ri}:${k}`) || null, (ri) => S[ri].us);
    if (JSON.stringify(mv) !== JSON.stringify(cur?.moves || {})) patch("matches", m.id, { moves: mv });
  }, [read, who, m.touches, court]);
  // a player picked for one touch carries to that player's other touches in the same rally
  const pick = (ri: number, pi: number): string => {
    const k = `${ri}:${pi}`; if (who[k] !== undefined) return who[k];
    const tr = drafts[ri]?.plays[pi]?.track;
    if (tr != null) for (let j = 0; j < drafts[ri].plays.length; j++) { const w = who[`${ri}:${j}`]; if (w && drafts[ri].plays[j].track === tr) return w; }
    return "";
  };
  const nameTouch = (t: number, pid: string) => { const cur = get("matches", m.id)?.touches; if (!cur) return; patch("matches", m.id, { touches: cur.map((x) => (Math.abs(x.t - t) < 0.02 ? { ...x, p: pid || undefined } : x)) }); };
  // a match tracked live already has its stats: the film read is for clips only, so nothing counts twice
  const tapped = logsOf(m.id).filter((l) => l.device !== "film-ai").reduce((n, l) => n + l.events.filter((e) => e.t !== "NS" && e.t !== "LU").length, 0);
  const clipsOnly = !m.film && tapped > 0;
  const counts = drafts.reduce((a, d, i) => (drop.has(i) ? a : a + d.plays.length), 0);
  const add = () => {
    if (!read) return;
    const id = m.id + "|film-ai", old = get("logs", id);
    let n = 0;
    const evs = toEvents(read.rallies, court!.us, (ri, pi) => pick(ri, pi) || null, (ri) => !drop.has(ri), { id: () => `ai-${Date.now().toString(36)}-${n++}`, base: m.createdAt || Date.now() });
    save("logs", { id, matchId: m.id, device: "film-ai", by: "FloorCall film reader", job: "all", events: (old?.events || []).concat(evs) });
    toast(`Added ${evs.length} plays from the film. Fix any of them in the match log like a tapped play.`);
    setRead(null);
  };
  const already = get("logs", m.id + "|film-ai")?.events.length || 0;
  // names from jersey numbers: close looks at our players who touched the ball, read by Claude
  const [jBusy, setJBusy] = useState<number | null>(null), [jMsg, setJMsg] = useState("");
  const asks = useMemo(() => { if (!read || !court) return 0; const S = setsOf(read.rallies, court.us); return Math.ceil(shotsFor(read.rallies, (ri) => S[ri].us).length / (PER_SHEET * SHEETS_PER_ASK)); }, [read, court]);
  const readNumbers = async () => {
    if (!read || !vid.current || !court) return;
    const S = setsOf(read.rallies, court.us), shots = shotsFor(read.rallies, (ri) => S[ri].us);
    if (!shots.length) { setJMsg("No players of ours to look at in this read."); return; }
    setJBusy(0); setJMsg(""); stop.current = false;
    try {
      const res = await readJerseys(vid.current, shots, (prompt, images) => askJson<Record<string, unknown>>(prompt, { images, tier: "default" }), { seek: seekVideo, onProgress: (f) => setJBusy(f), stop: () => stop.current });
      const nums = voteNumbers(shots, res), byNum = new Map(players.map((p) => [String(p.num), p.id]));
      const named: Record<string, string> = {}; let plays = 0; const seen = new Set<string>();
      drafts.forEach((d, ri) => d.plays.forEach((p, pi) => { if (p.track == null || TEAM_CODES.has(p.code)) return; const n = nums.get(`${ri}:${p.track}`), pid = n && byNum.get(n); if (pid && !who[`${ri}:${pi}`]) { named[`${ri}:${pi}`] = pid; plays++; } }));
      setWho((w) => ({ ...named, ...w }));
      // every touch in a named player's track, for clips by player
      const cur = get("matches", m.id)?.touches || [];
      const tn = new Map<number, string>();
      read.rallies.forEach((r, ri) => r.touches.forEach((t) => { const n = t.track != null && nums.get(`${ri}:${t.track}`), pid = n && byNum.get(n); if (pid) tn.set(Math.round(t.t * 100) / 100, pid); }));
      patch("matches", m.id, { touches: cur.map((x) => (x.p || !tn.has(x.t) ? x : { ...x, p: tn.get(x.t) })) });
      for (const n of nums.values()) seen.add(n);
      const off = [...seen].filter((n) => !byNum.has(n));
      setJMsg(nums.size ? `Read ${nums.size} of ${new Set(shots.map((s) => s.key)).size} players' numbers and named ${plays} plays. Check them below.${off.length ? ` Not on your roster: #${off.join(", #")}.` : ""}` : "No numbers were clear enough to read. Name the plays below.");
    } catch (e: any) { setJMsg(e?.name === "SecurityError" ? "This video can't be cut into pictures (it's from another site). Add the file itself to read numbers." : e?.message || "Couldn't read the numbers."); }
    setJBusy(null);
  };
  return <div className="stack as">
    <p className="small">FloorCall reads the film on this device: every touch, which side and player made it, and what it was (serve, pass, set, attack, block, dig), then drafts the stats. You check them and name the players before they count.</p>
    <div className="as-step"><b>1. Mark the court</b>
      {court && !shot ? <p className="small">Court marked. <button className="btn sm ghost" onClick={grab}>Mark it again</button></p>
        : shot === null ? <p className="small">Pause on a frame where the whole court shows, then <button className="btn sm" onClick={grab}>Use this frame</button></p>
        : <><p className="small">Tap where the side lines meet the end lines: <b>{ORDER[taps.length] || "done"}</b> ({taps.length} of 4).</p>
          <div className="as-court" role="button" aria-label={`Court corners: tap the ${ORDER[taps.length]} corner`} onClick={tap} style={{ aspectRatio: `${dims[0]} / ${dims[1]}`, backgroundImage: shot ? `url(${shot})` : undefined }}>
            <svg viewBox={`0 0 ${dims[0]} ${dims[1]}`} aria-hidden="true">{taps.length > 1 && <polyline points={taps.map((p) => p.join(",")).join(" ")} />}{taps.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={dims[0] / 120} />)}</svg>
          </div>
          {taps.length > 0 && <button className="btn sm ghost" onClick={() => setTaps([])}>Start over</button>}</>}
    </div>
    <div className="as-step"><b>2. Your side in set 1</b>
      <Seg label="Our side in set 1" value={court?.us || us1} onChange={(v) => { setUs1(v); if (court) patch("matches", m.id, { autoCourt: { ...court, us: v } }); }} options={[["near", "Near the camera"], ["far", "Far side"]]} />
      <span className="small muted">Teams switch sides each set; a long break in the film starts the next set.</span></div>
    <div className="as-step"><b>3. Read the film</b>
      {busy ? <div className="row"><progress max={1} value={busy.f} aria-label="Reading the film" /><span className="small muted" aria-live="polite">{Math.round(busy.f * 100)}% · {busy.msg}</span><button className="btn sm" onClick={() => { stop.current = true; }}>Stop</button></div>
        : <div className="row">{rallies.length > 0 ? <button className="btn primary" disabled={!court} onClick={() => run("rallies")}>Read {rallies.length} rallies</button>
            : <button className="btn primary" disabled={!court} onClick={() => run("whole")}>Read the whole film</button>}
          <button className="btn" disabled={!court} onClick={() => run("here")}>Read 3 minutes from here</button></div>}
      {!rallies.length && <span className="small muted">With sound, find the rallies from the whistle first (above the video): it's quicker. With no sound, “Read the whole film” finds the rallies from the ball itself.</span>}
      {err && <p className="hint warn" role="alert">{err}</p>}
    </div>
    {read && <div className="as-step"><b>4. Check and add</b>
      <p className="small">{read.rallies.length} rallies read in {Math.round(read.sec)} s. {read.rallies.filter((r) => r.winnerFrom === "next-serve").length} have the winner from the next serve; the rest are a best guess (marked). Blocks are the hardest call from behind the baseline: check them.</p>
      <div className="row">{jBusy != null ? <><progress max={1} value={jBusy} aria-label="Reading jersey numbers" /><button className="btn sm" onClick={() => { stop.current = true; }}>Stop</button></>
        : aiAvailable() ? <button className="btn" onClick={readNumbers}>Name players from jersey numbers{asks ? ` (${asks} AI request${asks === 1 ? "" : "s"})` : ""}</button>
        : <span className="small muted">Sign in to name players from their jersey numbers with AI.</span>}
        {jMsg && <span className="small" role="status">{jMsg}</span>}</div>
      {jBusy == null && aiAvailable() && !jMsg && <span className="small muted">Close looks at our players who touched the ball go to Claude to read their numbers. Nothing else from the film leaves this device.</span>}
      {already > 0 && <p className="hint warn">This match already has {already} plays from an earlier read. Adding more can count rallies twice.</p>}
      <ol className="as-rallies">{drafts.map((d, ri) => { const r = read.rallies[ri]; return <li key={ri} className={drop.has(ri) ? "off" : ""}>
        <div className="as-rh"><label className="row small"><input type="checkbox" checked={!drop.has(ri)} onChange={() => setDrop((s) => { const n = new Set(s); n.has(ri) ? n.delete(ri) : n.add(ri); return n; })} /> Set {d.set} · rally {ri + 1}</label>
          <button className="btn sm ghost" onClick={() => onSeek(r.start)}>{clock(r.start)}</button>
          <span className="small">{r.winner ? (r.winner === d.us ? "our point" : "their point") : "winner unclear"}{r.winnerFrom === "last-touch" ? " (guess)" : ""}</span></div>
        <div className="as-touches small muted">{r.touches.map((t) => `${t.half === d.us ? "us" : "them"} ${SKILL[t.skill || ""] || "touch"}`).join(" → ") || "no touches seen"}</div>
        {d.plays.length > 0 && <ul className="as-plays">{d.plays.map((p, pi) => <li key={pi}>
          <button className="btn sm ghost" onClick={() => onSeek(Math.max(0, p.vt - 1.5))} aria-label={`Watch ${ACTIONS[p.code].long} at ${clock(p.vt)}`}>{clock(p.vt)}</button>
          <span>{ACTIONS[p.code].long}</span>
          {!TEAM_CODES.has(p.code) && <select className="input" aria-label={`Who: ${ACTIONS[p.code].long} at ${clock(p.vt)}`} value={pick(ri, pi)} onChange={(e) => { const v = e.target.value; setWho((w) => ({ ...w, [`${ri}:${pi}`]: v })); nameTouch(p.vt, v); }}>
            <option value="">Who?</option>{players.map((pl) => <option key={pl.id} value={pl.id}>#{pl.num} {pl.first}</option>)}</select>}
        </li>)}</ul>}
      </li>; })}</ol>
      {clipsOnly ? <p className="small muted">This match was tracked live, so its stats are already in. Use the read for clips: Find clips → Clips by skill. Naming players above names their clips.</p>
        : <div className="row"><button className="btn primary" disabled={!counts} onClick={add}>Add {counts} plays to this match</button><button className="btn ghost" onClick={() => setRead(null)}>Discard</button></div>}
      {read.seen && <CheckFile m={m} read={read} />}
    </div>}
  </div>;
}

/** A check file: what the detector saw in each frame, the court, the contact sounds, what FloorCall read, and the coach's
 *  note of what really happened. It holds numbers only (boxes and times), no pictures; FloorCall's makers replay it
 *  with newer code to make the reader better on real gym film. */
function CheckFile({ m, read }: { m: Match; read: FilmRead }) {
  const [note, setNote] = useState("");
  const save = () => {
    const r2 = (x: number) => Math.round(x * 100) / 100, r1 = (x: number) => Math.round(x * 10) / 10;
    const seen = (read.seen || []).map((fs) => fs.map((f) => ({ t: r2(f.t), p: f.people.map((d) => [r1(d.box[0]), r1(d.box[1]), r1(d.box[2]), r1(d.box[3]), r2(d.score)]), b: f.balls.map((b) => [r1(b.x), r1(b.y), r1(b.r), r2(b.s)]) })));
    const out = { kind: "floorcall-film-check", v: 1, at: new Date().toISOString(), ua: navigator.userAgent, video: { w: read.w, h: read.h, fps: read.fps }, corners: read.corners, windows: read.windows, hits: get("matches", m.id)?.hits || [],
      read: read.rallies.map((r) => ({ start: r.start, end: r.end, winner: r.winner, touches: r.touches.map((t) => ({ t: r2(t.t), skill: t.skill, half: t.half, track: t.track, heard: t.heard })) })), note: note.trim(), seen };
    download(`film check ${m.opp || "match"} ${m.date}.json`, JSON.stringify(out), "application/json");
  };
  return <details className="as-check"><summary>Help make AI film better on your gym's film</summary>
    <p className="small muted">Saves a small file with what the reader saw in each frame (boxes and times, no pictures or names) and what it read. Add what really happened, then send the file to FloorCall.</p>
    <label className="field"><span>What really happened (optional)</span><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Rally 1: their serve, we passed, #7 killed it. Rally 2: they got a block." /></label>
    <button className="btn sm" onClick={save}>Save a check file</button>
  </details>;
}
