/** Parent livestreams on FloorCall Live: a parent (or a guardian the coaches approved) goes live from their phone
 * during the match, and signed-in followers watch it with the scoreboard on top. Video goes phone → Cloudflare Stream
 * → viewers over WebRTC (WHIP to send, WHEP to watch), well under a second behind, and nothing is recorded. Who may
 * stream or watch, and the team's monthly minutes, are decided by the database (stream_check, schema version 43). */
import { useEffect, useRef, useState } from "react";
import { currentUser, fn, rpc } from "../cloud/client";
import { MiniAuth } from "../cloud/MiniAuth";
import type { Replay } from "../sports/volleyball/engine";
import { tr } from "../lib/i18n";
import { ACTIONS } from "../sports/volleyball/actions";

interface Check { ok: boolean; enabled?: boolean; full?: boolean; live?: boolean; by?: string | null; mine?: boolean; id?: string | null; whep?: string | null; watch?: string; stream?: string; asked?: boolean }
const STUN = [{ urls: "stun:stun.cloudflare.com:3478" }];
const fake = (u: string) => u.startsWith("mock:"); // tests: no real video, the rest of the flow is real

/** WHIP / WHEP: send our offer to the address, get the answer back (standard HTTP signalling, no SDK). */
async function negotiate(pc: RTCPeerConnection, url: string): Promise<string | null> {
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise<void>((done) => { if (pc.iceGatheringState === "complete") return done(); const t = setTimeout(done, 2000); pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); done(); } }); });
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/sdp" }, body: pc.localDescription!.sdp });
  if (!r.ok) throw new Error("The stream didn't answer (" + r.status + ").");
  await pc.setRemoteDescription({ type: "answer", sdp: await r.text() });
  const loc = r.headers.get("location"); return loc ? new URL(loc, url).href : null;
}

/** The scoreboard over the video: names, this set's score, sets, who serves. */
function Bug({ R, us, them, nameOf }: { R: Replay; us: string; them: string; nameOf?: (id: string) => string }) {
  const c = R.cur;
  // the last play the bench tracked, on the video: "Kill · Maya"
  const lp = [...R.log].reverse().find((l) => l.kind === "stat") as any, a = lp && (ACTIONS as any)[lp.t];
  const last = a ? [tr(a.long || a.short || lp.t), lp.p && nameOf ? nameOf(lp.p) : ""].filter(Boolean).join(" · ") : "";
  return <div className="st-bug" aria-label={tr("Score")}>
    <span className={"st-side" + (c?.serve === "us" ? " srv" : "")}><b>{us}</b><em>{c?.us ?? 0}</em></span>
    <span className={"st-side" + (c?.serve === "them" ? " srv" : "")}><b>{them}</b><em>{c?.them ?? 0}</em></span>
    <small>{tr("Set")} {c?.n ?? R.sets.length} · {R.wonUs}–{R.wonThem}</small>
    {last && <small className="st-last">{last}</small>}
  </div>;
}

/** watchOnly: the bench's view (a coach statting while a parent streams): just the video while it's live, no going live. */
export function StreamBox({ code, matchId, live, R, us, them, nameOf, watchOnly, onHide }: { code: string; matchId: string; live: boolean; R: Replay; us: string; them: string; nameOf?: (id: string) => string; watchOnly?: boolean; onHide?: () => void }) {
  const [ck, setCk] = useState<Check | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [, bump] = useState(0);
  const [sending, setSending] = useState<{ id: string; pc: RTCPeerConnection | null; cam: MediaStream | null } | null>(null);
  const vid = useRef<HTMLVideoElement>(null), viewPc = useRef<RTCPeerConnection | null>(null), viewing = useRef<string | null>(null);
  const check = () => rpc("stream_check", { code, mid: matchId }, !currentUser()).then((x: Check) => setCk(x)).catch(() => setCk(null));
  useEffect(() => { check(); const t = setInterval(() => { if (document.visibilityState === "visible") check(); }, 15000); return () => clearInterval(t); }, [code, matchId]);
  // watching: connect when there's a stream and an address for us; count a minute at a time
  useEffect(() => {
    const url = !sending && ck?.live && ck.whep ? ck.whep : null;
    if (url === viewing.current) return;
    viewPc.current?.close(); viewPc.current = null; viewing.current = url;
    if (!url || fake(url)) return;
    const pc = new RTCPeerConnection({ iceServers: STUN, bundlePolicy: "max-bundle" }); viewPc.current = pc;
    pc.addTransceiver("video", { direction: "recvonly" }); pc.addTransceiver("audio", { direction: "recvonly" });
    const ms = new MediaStream(); pc.ontrack = (e) => { ms.addTrack(e.track); if (vid.current) { vid.current.srcObject = ms; vid.current.play().catch(() => {}); } };
    negotiate(pc, url).catch((e) => setErr(e.message));
  }, [ck?.whep, ck?.live, sending]);
  useEffect(() => () => { viewPc.current?.close(); }, []);
  // our own camera in the preview while streaming
  useEffect(() => { if (sending?.cam && vid.current) { vid.current.srcObject = sending.cam; vid.current.muted = true; vid.current.play().catch(() => {}); } }, [sending]);
  useEffect(() => {
    if (!ck?.id || !ck.whep || sending) return;
    const t = setInterval(() => rpc("stream_beat", { sid: ck.id }).then((x: any) => { if (x?.full || x?.live === false) check(); }).catch(() => {}), 60000);
    return () => clearInterval(t);
  }, [ck?.id, ck?.whep, sending]);
  // streaming: check in every 30 s; stop when the coaches stop it, turn streams off, or the month's minutes run out
  useEffect(() => {
    if (!sending) return;
    const t = setInterval(() => rpc("stream_alive", { sid: sending.id }).then((x: any) => { if (!x?.go) { stopSending(x?.why === "full" ? tr("This team's stream minutes are used up for the month.") : tr("The stream was stopped.")); } }).catch(() => {}), 30000);
    return () => clearInterval(t);
  }, [sending?.id]);
  const stopSending = async (why?: string) => {
    const s = sending; setSending(null);
    s?.pc?.close(); s?.cam?.getTracks().forEach((x) => x.stop());
    if (s) await fn("stream", { action: "stop", id: s.id }).catch(() => {});
    if (why) setErr(why); check();
  };
  const goLive = async () => {
    setErr(""); setBusy(true);
    let cam: MediaStream | null = null;
    try {
      const r: { id: string; whip: string } = await fn("stream", { action: "start", code, match_id: matchId });
      let pc: RTCPeerConnection | null = null;
      if (!fake(r.whip)) {
        cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: true });
        pc = new RTCPeerConnection({ iceServers: STUN, bundlePolicy: "max-bundle" });
        for (const tk of cam.getTracks()) pc.addTransceiver(tk, { direction: "sendonly" });
        await negotiate(pc, r.whip);
      }
      setSending({ id: r.id, pc, cam }); check();
    } catch (e: any) { cam?.getTracks().forEach((x) => x.stop()); setErr(e?.message || tr("Couldn't start the stream.")); }
    setBusy(false);
  };
  if (!ck?.ok) return null;
  const showVideo = !!sending || (ck.live && !!ck.whep);
  if (watchOnly) return showVideo ? <section className="st st-bench" aria-label={tr("Live video")}>
    <div className="st-stage"><video ref={vid} playsInline autoPlay muted controls />{ck.whep && fake(ck.whep) && <div className="st-fake">{tr("Live video")}</div>}
      <span className="st-live">● {tr("Live")}{ck.by ? " · " + tr("filmed by {name}", { name: ck.by }) : ""}</span></div>
    <div className="row"><span className="small muted">Stat from the stream: what you track shows on it for families.</span>{onHide && <button className="btn sm ghost" onClick={onHide}>Hide video</button>}</div>
    {err && <p className="small lv-err" role="alert">{err}</p>}
  </section> : null;
  return <section className="st" aria-label={tr("Live video")}>
    {showVideo && <div className="st-stage">
      <video ref={vid} playsInline autoPlay muted={!!sending} controls={!sending} />
      {!sending && ck.whep && fake(ck.whep) && <div className="st-fake">{tr("Live video")}</div>}
      <Bug R={R} us={us} them={them} nameOf={nameOf} />
      <span className="st-live">● {sending ? tr("You're live") : tr("Live")}{!sending && ck.by ? " · " + tr("filmed by {name}", { name: ck.by }) : ""}</span>
    </div>}
    {sending ? <div className="row"><button className="btn" onClick={() => stopSending()}>{tr("Stop streaming")}</button><span className="small muted">{tr("Followers of the team are watching. Nothing is recorded.")}</span></div>
      : ck.live && !ck.whep ? (ck.watch === "sign-in" ? <MiniAuth kind="parent" title={tr("{name} is streaming this match. Sign in to watch.", { name: ck.by || tr("A parent") })} t={tr} onIn={() => { bump((x) => x + 1); check(); }} />
        : <p className="small muted">{ck.watch === "full" ? tr("This team's stream minutes are used up for the month.") : tr("This stream isn't available to this account.")}</p>)
      : !ck.live && live && ck.stream === "ok" ? <><PreCheck /><div className="row"><button className="btn primary" disabled={busy} onClick={goLive}>{busy ? tr("Starting…") : tr("Go live from this phone")}</button><span className="small muted">{tr("Film the match for families following the team. Nothing is recorded.")}</span></div></>
      : !ck.live && live && ck.stream === "guardian" ? (ck.asked ? <p className="small muted">{tr("You asked to stream. The coaches will approve you.")}</p>
        : <div className="row"><button className="btn" onClick={() => rpc("stream_guardian_ask", { code }).then(check).catch((e: any) => setErr(e?.message || ""))}>{tr("Ask the coaches to let me stream")}</button><span className="small muted">{tr("Parents can stream right away; other family members need the coaches' OK.")}</span></div>)
      : null}
    {err && <p className="small lv-err" role="alert">{err}</p>}
  </section>;
}

/** Before going live: the things that end a stream halfway through a set. Battery and connection where the browser
 * says (not every phone does), and the two settings no web page can check. */
function PreCheck() {
  const [bat, setBat] = useState<{ level: number; charging: boolean } | null>(null);
  const net: string | undefined = (navigator as any).connection?.effectiveType;
  useEffect(() => { (navigator as any).getBattery?.().then((b: any) => setBat({ level: b.level, charging: b.charging })).catch(() => {}); }, []);
  const low = bat && !bat.charging && bat.level < 0.5, slow = net === "2g" || net === "slow-2g" || net === "3g";
  return <ul className="st-check" aria-label={tr("Before you go live")}>
    {bat && <li className={low ? "warn" : "ok"}>{low ? tr("Battery {n}%: a match can take most of it. Plug in if you can.", { n: Math.round(bat.level * 100) }) : tr("Battery {n}%{c}", { n: Math.round(bat.level * 100), c: bat.charging ? " · " + tr("charging") : "" })}</li>}
    {net && <li className={slow ? "warn" : "ok"}>{slow ? tr("Slow connection: the video will be choppy. Wi-Fi or a stronger signal helps.") : tr("Connection looks good")}</li>}
    <li>{tr("Turn on Do Not Disturb so a call doesn't stop the stream")}</li>
    <li>{tr("Hold the phone sideways, high and behind the end line if you can")}</li>
  </ul>;
}
