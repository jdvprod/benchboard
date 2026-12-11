/** Clips by skill, from the film itself: every attack, dig, serve, pass, set or block the film reader found
 * (src/film/auto), for our side, theirs or both, and for one player once they're named. Works on film with no sound
 * and no tracked stats. The clips become a film session to watch, draw on, share or turn into a reel. */
import { useMemo, useState } from "react";
import type { Match } from "../../data/model";
import { playerName } from "../../data/store";
import { toast } from "../../data/store";
import { addToSession } from "./Sessions";
import type { FilmItem } from "../../film/session";

type Sk = NonNullable<Match["touches"]>[number]["s"];
export const SKILLS: [Sk, string, string][] = [["attack", "Attacks", "attack"], ["dig", "Digs", "dig"], ["serve", "Serves", "serve"], ["receive", "Passes", "pass"], ["set", "Sets", "set"], ["block", "Blocks", "block"]];
/** How much of the play each clip shows: the lead-in, the touch, and what it led to. */
export const WINDOW: Record<Sk, [number, number]> = { serve: [1.5, 2.5], receive: [2, 2.5], set: [2, 2], attack: [2.5, 2], block: [2, 2], dig: [2.5, 2.5], over: [2, 2] };

export function clipsOf(touches: NonNullable<Match["touches"]>, skills: Sk[], side: "us" | "them" | "both", who: string): FilmItem[] {
  const pick = touches.filter((t) => (skills.includes(t.s) || (t.s === "over" && skills.includes("attack"))) && (side === "both" || t.h === side) && (!who || t.p === who));
  return pick.map((t, i) => {
    const [a, b] = WINDOW[t.s], name = t.p ? playerName(t.p) : "";
    const label = [SKILLS.find((x) => x[0] === t.s)?.[2] || "attack", t.h === "us" ? "us" : t.h === "them" ? "them" : "", name].filter(Boolean).join(" · ");
    return { id: `sk-${Math.round(t.t * 100)}-${i}`, start: Math.max(0, Math.round((t.t - a) * 10) / 10), end: Math.round((t.t + b) * 10) / 10, label: label.charAt(0).toUpperCase() + label.slice(1), ...(t.p ? { who: [t.p] } : {}) };
  });
}

export function SkillClips({ m, onAdded, onRead }: { m: Match; onAdded: (sessionId: string) => void; onRead?: () => void }) {
  const touches = m.touches || [];
  const [skills, setSkills] = useState<Sk[]>(["attack"]), [side, setSide] = useState<"us" | "them" | "both">("us"), [who, setWho] = useState("");
  const named = useMemo(() => [...new Set(touches.map((t) => t.p).filter((x): x is string => !!x))], [touches]);
  if (!touches.length) return <section className="card sk"><h3>Clips by skill</h3>
    <p className="small">Every attack, dig, serve or pass in this film as its own clip, even with no sound and nothing tracked. FloorCall reads the film first (about as long as the rallies take to play, on this device).</p>
    {onRead && <button className="btn primary" onClick={onRead}>Read the film</button>}</section>;
  const items = clipsOf(touches, skills, side, who);
  const count = (s: Sk) => touches.filter((t) => (t.s === s || (s === "attack" && t.s === "over")) && (side === "both" || t.h === side) && (!who || t.p === who)).length;
  const title = `vs ${m.opp}: ${skills.map((s) => SKILLS.find((x) => x[0] === s)![1].toLowerCase()).join(" and ")}${who ? " · " + playerName(who) : side === "us" ? "" : side === "them" ? " (theirs)" : " (both teams)"}`;
  return <section className="card sk"><h3>Clips by skill</h3>
    <p className="small muted">From the film reader: {touches.length} touches. Pick what you want to see.</p>
    <div className="pick" role="group" aria-label="Skills">{SKILLS.map(([k, l]) => <button key={k} aria-pressed={skills.includes(k)} onClick={() => setSkills((s) => (s.includes(k) ? s.filter((x) => x !== k) : s.concat(k)))}>{l} <span className="muted">{count(k)}</span></button>)}</div>
    <div className="row">
      <div className="seg" role="group" aria-label="Whose">{([["us", "Ours"], ["them", "Theirs"], ["both", "Both"]] as const).map(([k, l]) => <button key={k} aria-pressed={side === k} onClick={() => setSide(k)}>{l}</button>)}</div>
      {named.length > 0 && <select className="input" aria-label="Player" value={who} onChange={(e) => { setWho(e.target.value); if (e.target.value) setSide("us"); }}><option value="">Every player</option>{named.map((p) => <option key={p} value={p}>{playerName(p)}</option>)}</select>}
    </div>
    {!named.length && <p className="small muted">To make one player's clips, name who made the plays in AI stats (pick a name next to a play).</p>}
    <div className="row"><button className="btn primary" disabled={!items.length} onClick={() => { const s = addToSession(m, "new", items, title); toast(`Made “${s.title}” with ${items.length} clips`); onAdded(s.id); }}>Make {items.length} clip{items.length === 1 ? "" : "s"}</button></div>
  </section>;
}
