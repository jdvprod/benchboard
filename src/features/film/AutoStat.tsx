/** Film Room's AI stats: FloorCall reads the film (src/film/auto) and drafts the match's stats; the coach checks
 * them, names who made each play, and adds them. Everything runs on this device. */
import { useMemo, useRef, useState, type MouseEvent } from "react";
import type { Match } from "../../data/model";
import { activePlayers, get, patch, save, toast, useVersion } from "../../data/store";
import { Seg } from "../../ui/kit";
import { ACTIONS, ActionCode } from "../../sports/volleyball/actions";
import { readFilm, FilmRead } from "../../film/auto/run";
import { draftPlays, toEvents } from "../../film/auto/toEvents";
import type { Half } from "../../film/auto/rally";

const ORDER = ["near left", "near right", "far right", "far left"];
const TEAM_CODES = new Set<ActionCode>(["OK", "OA", "OE", "TP", "UP"]);
const clock = (s: number) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.floor(s % 60); return (h ? h + ":" + String(m).padStart(2, "0") : String(m)) + ":" + String(x).padStart(2, "0"); };
const SKILL: Record<string, string> = { serve: "serve", receive: "pass", set: "set", attack: "attack", block: "block", dig: "dig", over: "over" };

export function AutoStat({ m, vid, onSeek }: { m: Match; vid: { current: HTMLVideoElement | null }; onSeek: (t: number) => void }) {
  useVersion();
  const court = m.autoCourt, rallies = m.rallies || [];
  const [shot, setShot] = useState<string | null>(null), [dims, setDims] = useState<[number, number]>([1920, 1080]), [taps, setTaps] = useState<[number, number][]>(court?.corners || []);
  const [us1, setUs1] = useState<Half>(court?.us || "near");
  const [busy, setBusy] = useState<{ f: number; msg: string } | null>(null), stop = useRef(false), [err, setErr] = useState("");
  const [read, setRead] = useState<FilmRead | null>(null), [who, setWho] = useState<Record<string, string>>({}), [drop, setDrop] = useState<Set<number>>(new Set());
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
  const windows = (fromHere: boolean) => {
    const v = vid.current!, t = v?.currentTime || 0;
    if (fromHere || !rallies.length) return [{ start: t, end: Math.min(v.duration || t + 180, t + 180) }];
    return rallies.map((r) => ({ start: Math.max(0, r.start - 1.5), end: r.end + 0.5 }));
  };
  const run = async (fromHere: boolean) => {
    if (!court || !vid.current) return;
    setErr(""); setRead(null); setWho({}); setDrop(new Set()); stop.current = false; setBusy({ f: 0, msg: "loading the detector" });
    try { setRead(await readFilm(vid.current, court.corners, windows(fromHere), { onProgress: (f, msg) => setBusy({ f, msg }), stop: () => stop.current })); }
    catch (e: any) { setErr(e?.message || "Couldn't read the film on this device."); }
    setBusy(null);
  };
  const drafts = useMemo(() => (read ? draftPlays(read.rallies, court?.us || us1) : []), [read, court?.us, us1]);
  // a player picked for one touch carries to that player's other touches in the same rally
  const pick = (ri: number, pi: number): string => {
    const k = `${ri}:${pi}`; if (who[k] !== undefined) return who[k];
    const tr = drafts[ri]?.plays[pi]?.track;
    if (tr != null) for (let j = 0; j < drafts[ri].plays.length; j++) { const w = who[`${ri}:${j}`]; if (w && drafts[ri].plays[j].track === tr) return w; }
    return "";
  };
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
        : <div className="row">{rallies.length > 0 && <button className="btn primary" disabled={!court} onClick={() => run(false)}>Read {rallies.length} rallies</button>}
          <button className={"btn" + (rallies.length ? "" : " primary")} disabled={!court} onClick={() => run(true)}>Read 3 minutes from here</button></div>}
      {!rallies.length && <span className="small muted">Tip: find the rallies from the whistle first (above the video), so it reads only the rallies and skips the dead time.</span>}
      {err && <p className="hint warn" role="alert">{err}</p>}
    </div>
    {read && <div className="as-step"><b>4. Check and add</b>
      <p className="small">{read.rallies.length} rallies read in {Math.round(read.sec)} s. {read.rallies.filter((r) => r.winnerFrom === "next-serve").length} have the winner from the next serve; the rest are a best guess (marked). Blocks are the hardest call from behind the baseline: check them.</p>
      {already > 0 && <p className="hint warn">This match already has {already} plays from an earlier read. Adding more can count rallies twice.</p>}
      <ol className="as-rallies">{drafts.map((d, ri) => { const r = read.rallies[ri]; return <li key={ri} className={drop.has(ri) ? "off" : ""}>
        <div className="as-rh"><label className="row small"><input type="checkbox" checked={!drop.has(ri)} onChange={() => setDrop((s) => { const n = new Set(s); n.has(ri) ? n.delete(ri) : n.add(ri); return n; })} /> Set {d.set} · rally {ri + 1}</label>
          <button className="btn sm ghost" onClick={() => onSeek(r.start)}>{clock(r.start)}</button>
          <span className="small">{r.winner ? (r.winner === d.us ? "our point" : "their point") : "winner unclear"}{r.winnerFrom === "last-touch" ? " (guess)" : ""}</span></div>
        <div className="as-touches small muted">{r.touches.map((t) => `${t.half === d.us ? "us" : "them"} ${SKILL[t.skill || ""] || "touch"}`).join(" → ") || "no touches seen"}</div>
        {d.plays.length > 0 && <ul className="as-plays">{d.plays.map((p, pi) => <li key={pi}>
          <button className="btn sm ghost" onClick={() => onSeek(Math.max(0, p.vt - 1.5))} aria-label={`Watch ${ACTIONS[p.code].long} at ${clock(p.vt)}`}>{clock(p.vt)}</button>
          <span>{ACTIONS[p.code].long}</span>
          {!TEAM_CODES.has(p.code) && <select className="input" aria-label={`Who: ${ACTIONS[p.code].long} at ${clock(p.vt)}`} value={pick(ri, pi)} onChange={(e) => setWho((w) => ({ ...w, [`${ri}:${pi}`]: e.target.value }))}>
            <option value="">Who?</option>{players.map((pl) => <option key={pl.id} value={pl.id}>#{pl.num} {pl.first}</option>)}</select>}
        </li>)}</ul>}
      </li>; })}</ol>
      <div className="row"><button className="btn primary" disabled={!counts} onClick={add}>Add {counts} plays to this match</button><button className="btn ghost" onClick={() => setRead(null)}>Discard</button></div>
    </div>}
  </div>;
}
