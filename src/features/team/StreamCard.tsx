/** Livestreams on FloorCall Live, for the team's coaches: on or off, this month's minutes against the cap (FloorCall
 * pays for them until payments start), guardians waiting for an OK to stream, and any stream that's live now. */
import { useEffect, useState } from "react";
import { rpc } from "../../cloud/client";
import { isLinked } from "../../cloud/sync";
import { team, toast } from "../../data/store";
import { Card } from "../../ui/kit";
import { isViewer } from "../../app/viewAs";

interface Adm { enabled: boolean; cap: number; used: number; guardians: { user_id: string; status: string; email: string; name: string | null }[]; live: { id: string; match_id: string; by: string; since: string }[] }

export function StreamCard() {
  const t = team()!, [a, setA] = useState<Adm | null>(null), [err, setErr] = useState("");
  const load = () => rpc("stream_admin", { t: t.id }).then(setA).catch((e: any) => setErr(/stream_admin|function/i.test(e?.message || "") ? "Run supabase/schema.sql (version 43) to turn on livestreams." : e?.message || "Couldn't load livestreams."));
  // fresh while it's open: new requests to stream, streams starting and stopping
  useEffect(() => { if (!isLinked(t.id)) return; load(); const i = setInterval(() => { if (document.visibilityState === "visible") load(); }, 20000); return () => clearInterval(i); }, [t.id]);
  if (!isLinked(t.id) || isViewer(t.id)) return null;
  const act = (f: () => Promise<unknown>, done: string) => f().then(() => { toast(done); load(); }).catch((e: any) => toast(e?.message || "Couldn't do that."));
  const pct = a ? Math.min(100, Math.round((a.used / Math.max(1, a.cap)) * 100)) : 0;
  return <Card title="Livestreams on FloorCall Live" actions={a ? <label className="row small"><input type="checkbox" checked={a.enabled} onChange={(e) => act(() => rpc("stream_set", { t: t.id, on_: e.target.checked }), e.target.checked ? "Livestreams on" : "Livestreams off")} /> Allow livestreams</label> : null}>
    <p className="small muted">During a match, a parent can go live from their phone on FloorCall Live, and families following the team watch it with the score on top. Only signed-in followers can watch, each stream shows who's filming, and nothing is recorded. Other family members (grandparents, guardians) ask first and you approve them here.</p>
    {err && <p className="hint warn">{err}</p>}
    {a && <>
      <div className="stack" style={{ gap: 4 }}><div className="row small"><b>{a.used.toLocaleString()}</b> of {a.cap.toLocaleString()} minutes watched this month</div>
        <progress max={100} value={pct} aria-label="Minutes watched this month" /></div>
      {a.live.length > 0 && <ul className="log">{a.live.map((s) => <li key={s.id} className="row"><span><b>Live now</b> · filmed by {s.by}</span>
        <button className="btn sm" onClick={() => act(() => rpc("stream_stop", { sid: s.id }), "Stream stopped")}>Stop it</button></li>)}</ul>}
      {a.guardians.length > 0 && <ul className="log">{a.guardians.map((g) => <li key={g.user_id} className="row"><span>{g.name || g.email} <span className="small muted">{g.email}{g.status === "approved" ? " · can stream" : " · asked to stream"}</span></span>
        {g.status !== "approved" && <button className="btn sm primary" onClick={() => act(() => rpc("stream_guardian_decide", { t: t.id, uid: g.user_id, approve: true }), "Approved")}>Approve</button>}
        <button className="btn sm ghost" onClick={() => act(() => rpc("stream_guardian_decide", { t: t.id, uid: g.user_id, approve: false }), g.status === "approved" ? "Removed" : "Turned down")}>{g.status === "approved" ? "Remove" : "Turn down"}</button></li>)}</ul>}
    </>}
  </Card>;
}
