/** Link phones with no internet (see src/cloud/peer.ts): the card on the main phone, the page the other phone opens
 * from the QR code, and the page the main phone's camera opens with the answer. */
import { useEffect, useState } from "react";
import { hostLink, joinLink, Link, linkedTeam, linksNow, onLinks, peerSupported, returnAnswer, unlink } from "../../cloud/peer";
import { qrSvg } from "../../lib/qr";
import { setPrefs, state, useVersion } from "../../data/store";
import { go } from "../../app/router";
import { wantsAuthGate } from "../../cloud/AuthPage";

function useLinks() { const [, set] = useState(0); useEffect(() => onLinks(() => set((n) => n + 1)), []); return linksNow(); }
const QR = ({ url, label }: { url: string; label: string }) => <div className="lp-qr" role="img" aria-label={label} data-url={url} dangerouslySetInnerHTML={{ __html: qrSvg(url) }} />;
const stateText = (l: Link) => l.state === "open" ? "linked" : l.state === "connecting" ? "connecting…" : "waiting for their code";
const why = (e: unknown) => (e as Error)?.message === "no-local-network"
  ? "This phone isn't on a local network. Turn on Wi-Fi or your hotspot first."
  : "Couldn't set up the link on this phone.";

/** On the main phone (Tracking panel): show a code, then scan theirs. */
export function LinkPhones() {
  const ls = useLinks(), [url, setUrl] = useState(""), [s, setS] = useState(0), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!peerSupported()) return null;
  const waiting = ls.find((l) => l.s === s && l.state === "waiting");
  const start = async () => { setErr(""); setBusy(true); try { const r = await hostLink(); setUrl(r.url); setS(r.link.s); } catch (e) { setErr(why(e)); } setBusy(false); };
  return <details className="lp" open={!!url || ls.length > 0}>
    <summary><b>No internet? Link phones directly</b>{ls.some((l) => l.state === "open") && <span className="lp-on"> · {ls.filter((l) => l.state === "open").length} linked</span>}</summary>
    <ol className="lp-steps">
      <li>Turn on your hotspot and have the other phone join it, or both join the gym's Wi-Fi (it doesn't need internet).</li>
      <li>They scan your code with their camera app.</li>
      <li>Their phone shows a code. Scan it with your camera app; it opens FloorCall and finishes the link.</li>
    </ol>
    {ls.length > 0 && <ul className="lp-list">{ls.map((l) => <li key={l.s}><span>{l.state === "waiting" ? <b>Your code is showing</b> : <><b>{l.name || "Another phone"}</b> · {stateText(l)}</>}</span>
      <button className="btn sm ghost" onClick={() => { unlink(l); if (l.s === s) { setUrl(""); setS(0); } }}>{l.state === "open" ? "Unlink" : "Cancel"}</button></li>)}</ul>}
    {waiting && url ? <div className="lp-show"><QR url={url} label="Code for the other phone to scan" /><p className="small muted">Keep this screen open until it says linked. Use FloorCall in your phone's browser (on an iPhone, Safari) so the code you scan back reaches this tab.</p></div>
      : <button className="btn sm" disabled={busy} onClick={start}>{busy ? "Getting ready…" : ls.some((l) => l.state === "open") ? "Link another phone" : "Show my code"}</button>}
    {err && <p className="small lp-err" role="alert">{err}</p>}
    <p className="small muted">Linked phones see each other's plays as they're entered. Split the work under "My job on this device" so only one phone keeps score. Anything entered goes to the cloud when a phone gets internet again.</p>
  </details>;
}

/** The other phone, opened from the main phone's code: answer, show a code back, then open the match. */
export function LinkJoin({ payload }: { payload: string }) {
  useVersion();
  if (state.ready && wantsAuthGate()) return <div className="page lp-page"><h1>Link to the main phone</h1>
    <div className="banner warn"><p><b>Sign in to FloorCall on this phone first.</b> Do it once while you have internet; after that this phone can link with no internet any time.</p></div>
    <p><a className="btn primary" href="#/account">Sign in</a></p>
    <p className="small muted">A parent helping with no account can track from a helper link instead (it needs a signal): the main phone makes one under Tracking.</p></div>;
  return <LinkJoinIn payload={payload} />;
}
function LinkJoinIn({ payload }: { payload: string }) {
  const ls = useLinks(), [url, setUrl] = useState(""), [s, setS] = useState(0), [err, setErr] = useState("");
  useEffect(() => { let off = false; joinLink(payload).then((r) => { if (!off) { setUrl(r.url); setS(r.link.s); } }, (e) => setErr((e as Error)?.message === "bad-code" ? "This code didn't come through whole. Scan it again." : why(e))); return () => { off = true; }; }, [payload]);
  const l = ls.find((x) => x.s === s), open = l?.state === "open";
  const teamId = open ? linkedTeam() : null;
  return <div className="page lp-page"><h1>Link to the main phone</h1>
    {err ? <div className="banner warn"><p>{err}</p></div>
      : !url ? <p className="muted">Getting ready…</p>
      : open ? <div className="stack"><div className="banner"><p><b>Linked{l?.name ? ` to ${l.name}` : ""}.</b> You'll see each other's plays as they're entered.</p></div>
          {teamId ? <button className="btn primary" onClick={() => { setPrefs({ teamId, job: state.prefs.job && state.prefs.job !== "all" ? state.prefs.job : "stats" }); go("track"); }}>Open the match</button> : <p className="muted">Waiting for the match…</p>}
          <p className="small muted">Keep FloorCall open on this phone while you track. This phone starts on stats only; change it under Tracking.</p></div>
      : <div className="stack"><p>Now scan this with the main phone's camera app. It finishes the link.</p><QR url={url} label="Code for the main phone to scan" /><p className="small muted">{l?.state === "closed" ? "The link didn't connect. Check both phones are on the same hotspot or Wi-Fi, then scan the main phone's code again." : "Both phones need to be on the same hotspot or Wi-Fi."}</p></div>}
  </div>;
}

/** The main phone's camera opened this with the other phone's answer: hand it to the waiting tab. */
export function LinkReturn({ payload }: { payload: string }) {
  const [res, setRes] = useState<boolean | null>(null);
  useEffect(() => { returnAnswer(payload).then(setRes); }, [payload]);
  return <div className="page lp-page"><h1>Linking phones</h1>
    {res === null ? <p className="muted">Finishing the link…</p>
      : res ? <div className="banner"><p><b>Done.</b> Go back to the FloorCall tab that showed the code; it says linked in a moment. You can close this tab.</p></div>
      : <div className="banner warn"><p>Couldn't find the FloorCall tab that showed the code. It has to be open in this same browser: on an iPhone the camera opens Safari, so use FloorCall in Safari (not the home-screen app) when linking. Then show your code again and rescan.</p></div>}
  </div>;
}
