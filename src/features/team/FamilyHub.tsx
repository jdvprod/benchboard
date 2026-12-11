/** Players and parents in the coach app: no coaching tools and no team of their own to set up. Their places are
 * FloorCall Live (their team, the gamecast, livestreams, their lessons), the Motion lab, Recruit (athletes) and Beach,
 * and following their team here with the coach's view-only code. */
import { useState } from "react";
import { placeUrl } from "../../cloud/links";
import { cloudAvailable, currentUser, userMeta } from "../../cloud/client";
import { joinWithCode, joinedMsg } from "../../cloud/sync";
import { toast } from "../../data/store";
import { go } from "../../app/router";

export const isFamily = () => { const k = userMeta().kind; return !!currentUser() && (k === "athlete" || k === "parent"); };

export function FamilyLinks() {
  const athlete = userMeta().kind === "athlete";
  const tiles: [string, string, string, boolean][] = [
    [placeUrl("live"), "FloorCall Live", "Your team's scores, schedule and gamecast, and livestreams of the match.", true],
    [placeUrl("motion"), "Motion lab", "Film a rep: jump height, arm speed and the first thing to fix.", true],
    [placeUrl("live", "lessons"), "Lessons", "Private lessons and clinics with your trainer, and your progress.", true],
    ...(athlete ? [[placeUrl("recruit"), "Recruit", "Your recruiting profile, clips and emails to college coaches.", true] as [string, string, string, boolean]] : []),
    ["#/beach", "Beach", "Score and stat your beach matches.", false],
  ];
  return <div className="fam-tiles">{tiles.map(([href, name, what, out]) => <a key={name} className="auth-alt-btn" href={href} {...(out ? { target: "_blank", rel: "noopener" } : {})}><b>{name}</b><span>{what}</span></a>)}</div>;
}

export function FamilyHub() {
  const [code, setCode] = useState(""), [busy, setBusy] = useState(false), [msg, setMsg] = useState("");
  const parent = userMeta().kind === "parent";
  return <div className="fam">
    <h1 className="auth-title">Your FloorCall</h1>
    <p className="auth-sub">Signed in as <b>{currentUser()!.email}</b>. {parent ? "Follow your player's team" : "Follow your team"} with the view-only code from the coach: results, stats and the schedule. Coaching tools are for coaches.</p>
    {cloudAvailable() && <form className="auth-join" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setMsg(""); try { const id = await joinWithCode(code); toast(joinedMsg(id)); go("home"); } catch (err: any) { setMsg(err?.message || "That code didn't work."); } setBusy(false); }}>
      <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="View-only code" aria-label="View-only code" maxLength={8} />
      <button className="btn" disabled={busy || code.trim().length < 4}>Follow team</button>
    </form>}
    {msg && <p className="auth-err box" role="alert">{msg}</p>}
    <div className="auth-or"><span>also on FloorCall</span></div>
    <FamilyLinks />
    <p className="small muted" style={{ marginTop: 14 }}>Coaching a team? Coach accounts are separate. Sign out and create one as a coach.</p>
  </div>;
}
