/** Clips by skill, from the film itself: every attack, dig, serve, pass, set or block the film reader found
 * (src/film/auto), for our side, theirs or both, and for one player once they're named. Works on film with no sound
 * and no tracked stats. The clips become a film session to watch, draw on, share or turn into a reel. */
import { useMemo, useState } from "react";
import type { Match } from "../../data/model";
import { playerName } from "../../data/store";
import { toast } from "../../data/store";
import { addToSession } from "./Sessions";
import type { FilmItem } from "../../film/session";
import { namesFromStats } from "../../film/align";
import type { FilmTiming } from "../../film/clips";
import type { LogEntry } from "../../sports/volleyball/engine";
import { linesOf, setTempo, speedTable } from "../../film/lines";
import { CourtSvg } from "../../ui/court";
import { ReelMaker } from "../../film/ReelMaker";
import type { Clip } from "../../film/clips";

type Sk = NonNullable<Match["touches"]>[number]["s"];
export const SKILLS: [Sk, string, string][] = [["attack", "Attacks", "attack"], ["dig", "Digs", "dig"], ["serve", "Serves", "serve"], ["receive", "Passes", "pass"], ["set", "Sets", "set"], ["block", "Blocks", "block"]];
/** How much of the play each clip shows: the lead-in, the touch, and what it led to. */
export const WINDOW: Record<Sk, [number, number]> = { serve: [1.5, 2.5], receive: [2, 2.5], set: [2, 2], attack: [2.5, 2], block: [2, 2], dig: [2.5, 2.5], over: [2, 2] };

/** rallies: when given, each clip is the whole rally the touch is in (one clip per rally). */
export function clipsOf(touches: NonNullable<Match["touches"]>, skills: Sk[], side: "us" | "them" | "both", who: string, rallies?: { start: number; end: number }[], scored = false, set = 0): FilmItem[] {
  const pick = touches.filter((t) => (skills.includes(t.s) || (t.s === "over" && skills.includes("attack"))) && (side === "both" || t.h === side) && (!who || t.p === who) && (!scored || t.w) && (!set || t.n === set));
  const used = new Set<number>();
  return pick.flatMap((t, i) => {
    const fast = t.v && (t.s === "serve" || t.s === "attack" || t.s === "over") ? speedLabel(t.v[0]) : "";
    const name = t.p ? playerName(t.p) : "", won = t.w ? (t.s === "serve" ? "ace" : t.s === "block" ? "stuff block" : "kill") : "";
    const ri = rallies ? rallies.findIndex((r) => t.t >= r.start - 0.5 && t.t <= r.end + 0.5) : -1;
    if (rallies && ri >= 0) {
      if (used.has(ri)) return [];
      used.add(ri); const r = rallies[ri];
      const label = [won || SKILLS.find((x) => x[0] === t.s)?.[2] || "attack", name, fast, `rally ${ri + 1}`].filter(Boolean).join(" · ");
      return [{ id: `skr-${ri}`, start: r.start, end: r.end, label: label.charAt(0).toUpperCase() + label.slice(1), ...(t.p ? { who: [t.p] } : {}) }];
    }
    const [a, b] = WINDOW[t.s];
    const label = [won || SKILLS.find((x) => x[0] === t.s)?.[2] || "attack", fast, t.h === "us" ? "us" : t.h === "them" ? "them" : "", name].filter(Boolean).join(" · ");
    return [{ id: `sk-${Math.round(t.t * 100)}-${i}`, start: Math.max(0, Math.round((t.t - a) * 10) / 10), end: Math.round((t.t + b) * 10) / 10, label: label.charAt(0).toUpperCase() + label.slice(1), ...(t.p ? { who: [t.p] } : {}) }];
  });
}

export function SkillClips({ m, T, log, onAdded, onRead }: { m: Match; T?: FilmTiming; log?: LogEntry[]; onAdded: (sessionId: string) => void; onRead?: () => void }) {
  // names: the ones picked in AI stats, plus any the tapped stats of the same rally give (see align.ts)
  const touches = useMemo(() => (m.touches && T?.rally?.size && log ? namesFromStats(m.touches, T.rally, log) : m.touches || []), [m.touches, T, log]);
  const fromStats = touches.filter((t, i) => t.p && !m.touches?.[i]?.p).length;
  const [skills, setSkills] = useState<Sk[]>(["attack"]), [side, setSide] = useState<"us" | "them" | "both">("us"), [who, setWho] = useState(""), [whole, setWhole] = useState(false), [scored, setScored] = useState(false), [set, setSet] = useState(0), [reel, setReel] = useState(false);
  const rallies = m.rallies?.length ? m.rallies : undefined;
  const named = useMemo(() => [...new Set(touches.map((t) => t.p).filter((x): x is string => !!x))], [touches]);
  if (!touches.length) return <section className="card sk"><h3>Clips by skill</h3>
    <p className="small">Every attack, dig, serve or pass in this film as its own clip, even with no sound and nothing tracked. FloorCall reads the film first (about as long as the rallies take to play, on this device).</p>
    {onRead && <button className="btn primary" onClick={onRead}>Read the film</button>}</section>;
  const items = clipsOf(touches, skills, side, who, whole ? rallies : undefined, scored, set);
  const sets = [...new Set(touches.map((t) => t.n).filter((n): n is number => !!n))].sort();
  const anyWon = touches.some((t) => t.w);
  const count = (s: Sk) => touches.filter((t) => (t.s === s || (s === "attack" && t.s === "over")) && (side === "both" || t.h === side) && (!who || t.p === who) && (!scored || t.w) && (!set || t.n === set)).length;
  const title = `vs ${m.opp}: ${skills.map((s) => SKILLS.find((x) => x[0] === s)![1].toLowerCase()).join(" and ")}${who ? " · " + playerName(who) : side === "us" ? "" : side === "them" ? " (theirs)" : " (both teams)"}`;
  return <section className="card sk"><h3>Clips by skill</h3>
    <p className="small muted">From the film reader: {touches.length} touches{fromStats ? `, ${fromStats} named from your tracked stats` : ""}. Pick what you want to see.</p>
    <div className="pick" role="group" aria-label="Skills">{SKILLS.map(([k, l]) => <button key={k} aria-pressed={skills.includes(k)} onClick={() => setSkills((s) => (s.includes(k) ? s.filter((x) => x !== k) : s.concat(k)))}>{l} <span className="muted">{count(k)}</span></button>)}</div>
    <div className="row">
      <div className="seg" role="group" aria-label="Whose">{([["us", "Ours"], ["them", "Theirs"], ["both", "Both"]] as const).map(([k, l]) => <button key={k} aria-pressed={side === k} onClick={() => setSide(k)}>{l}</button>)}</div>
      {named.length > 0 && <select className="input" aria-label="Player" value={who} onChange={(e) => { setWho(e.target.value); if (e.target.value) setSide("us"); }}><option value="">Every player</option>{named.map((p) => <option key={p} value={p}>{playerName(p)}</option>)}</select>}
      {sets.length > 1 && <select className="input" aria-label="Set" value={set} onChange={(e) => setSet(+e.target.value)}><option value={0}>Every set</option>{sets.map((n) => <option key={n} value={n}>Set {n}</option>)}</select>}
    </div>
    {!named.length && <p className="small muted">To make one player's clips, name who made the plays in AI stats (pick a name next to a play). A match tracked live names them for you once the whistle finds its rallies.</p>}
    {anyWon && <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={scored} onChange={(e) => setScored(e.target.checked)} /> Only plays that won the point (kills, aces, stuff blocks)</label>}
    {rallies && <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={whole} onChange={(e) => setWhole(e.target.checked)} /> Whole rally, whistle to whistle</label>}
    <div className="row"><button className="btn primary" disabled={!items.length} onClick={() => { const s = addToSession(m, "new", items, title); toast(`Made “${s.title}” with ${items.length} clips`); onAdded(s.id); }}>Make {items.length} clip{items.length === 1 ? "" : "s"}</button>
      {who && m.video && <button className="btn" disabled={!items.length} aria-expanded={reel} onClick={() => setReel((x) => !x)}>Make {playerName(who)}'s highlight video</button>}</div>
    {!who && m.video && <p className="small muted" style={{ margin: 0 }}>Pick a player to turn their clips into a highlight video (title card, captions, their numbers) for college coaches.</p>}
    {reel && who && m.video && <ReelMaker id={who} pool={reelPool(m, items, who)} onClose={() => setReel(false)} />}
    <FilmLines touches={touches} side={side} who={who} set={set} />
  </section>;
}

/** A speed as people say it: mph, or km/h where the phone is set to metric. */
const metric = () => { try { return !/^en(-(US|GB|LR|MM))?$/i.test(navigator.language); } catch { return false; } };
export const speedLabel = (mps: number) => (metric() ? `${Math.round(mps * 3.6)} km/h` : `${Math.round(mps * 2.23694)} mph`);

/** Clips by skill as highlight-video clips: the label says what it was (Kill, Ace, Dig…), the code ranks it. */
const CODE: [RegExp, string][] = [[/^Kill/, "K"], [/^Ace/, "SA"], [/^Stuff/, "BS"], [/^Dig/, "D"], [/^Attack/, "TA"], [/^Serve/, "SI"], [/^Pass/, "P3"], [/^Set/, "AST"], [/^Block/, "BT"]];
export function reelPool(m: Match, items: FilmItem[], who: string): Clip[] {
  return items.map((it) => ({ id: `${m.id}:${it.id}`, matchId: m.id, url: m.video!, start: it.start, end: it.end, label: it.label.split(" · ")[0], t: CODE.find(([r]) => r.test(it.label))?.[1] || "TA", p: who, date: m.date, opp: m.opp }));
}

/** Where the swings and serves went, drawn on the court, and how quick the sets are: from the film alone. */
function FilmLines({ touches, side, who, set }: { touches: NonNullable<Match["touches"]>; side: "us" | "them" | "both"; who: string; set: number }) {
  const [kind, setKind] = useState<"attack" | "serve">("attack");
  const lines = linesOf(touches, kind, { side, who, set });
  const tempo = setTempo(touches.filter((t) => !set || t.n === set), side === "them" ? "them" : "us");
  const speeds = speedTable(touches.filter((t) => (!set || t.n === set) && (!who || t.p === who)), side === "them" ? "them" : "us");
  if (!touches.some((t) => t.c)) return null;
  const won = lines.filter((l) => l.won).length;
  return <div className="sk-lines">
    <div className="row between"><b>{kind === "attack" ? "Attack lines" : "Serve lines"}</b>
      <div className="seg" role="group" aria-label="Lines">{([["attack", "Attacks"], ["serve", "Serves"]] as const).map(([k, l]) => <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div></div>
    {lines.length ? <>
      <CourtSvg half="both" label={`${kind === "attack" ? "Attack" : "Serve"} lines`} className="courtsvg sk-court" labels={{ top: "Them", bottom: "Us" }}
        arrows={lines.map((l) => ({ x1: l.from[0], y1: l.from[1], x2: l.to[0], y2: l.to[1], color: l.h === "us" ? "var(--us)" : "var(--them)", dashed: !l.won, title: `${l.p ? playerName(l.p) + ": " : ""}${l.won ? (kind === "attack" ? "kill" : "ace") : "kept in play"}${l.n ? `, set ${l.n}` : ""}` }))} />
      <p className="small muted" style={{ margin: 0 }}>{lines.length} {kind === "attack" ? "swings" : "serves"} from where they were played to where the other side played them{won ? `; solid lines won the point (${won})` : ""}. Points with no one reaching the ball have no line.</p>
    </> : <p className="small muted">No {kind === "attack" ? "swings" : "serves"} with both ends seen for this pick.</p>}
    {speeds.length > 0 && <div className="tbl"><table className="sk-speed"><caption className="small muted">Ball speed off the hand, from the film. <details className="sk-how"><summary>How it's measured</summary>The court's corners fix where the camera is and how it sees; each sighting of the ball in flight is then a line through the gym, and FloorCall finds the one flight (gravity and air drag included) that fits them all, between the hitter and the player who played it next. Within about 3% when the ball is seen in flight from a camera high behind the end line; a short swing straight away from the camera is less sure. Speeds too unsure to mean anything aren't shown.</details></caption>
      <thead><tr><th className="l">Player</th><th>Fastest serve</th><th>Avg serve</th><th>Fastest swing</th><th>Avg swing</th></tr></thead>
      <tbody>{speeds.map((x) => <tr key={x.p || "-"}><td className="l">{x.p ? playerName(x.p) : "Not named"}</td><td>{x.serve ? speedLabel(x.serve.top) : "–"}</td><td>{x.serve ? `${speedLabel(x.serve.avg)} (${x.serve.n})` : "–"}</td><td>{x.swing ? speedLabel(x.swing.top) : "–"}</td><td>{x.swing ? `${speedLabel(x.swing.avg)} (${x.swing.n})` : "–"}</td></tr>)}</tbody></table></div>}
    {kind === "attack" && tempo.length > 0 && <div className="tbl"><table className="sk-tempo"><caption className="small muted">Hitting from the film: first ball is off the serve receive, transition off a dig or free ball. Set to swing: lower is a quicker set.</caption>
      <thead><tr><th>Hitter</th><th>Swings</th><th>Kills</th><th>First ball</th><th>Transition</th><th>Set to swing</th></tr></thead>
      <tbody>{tempo.map((x) => <tr key={x.p || "-"}><td className="l">{x.p ? playerName(x.p) : "Not named"}</td><td>{x.swings}</td><td>{x.kills}</td><td>{x.fbk}/{x.fb}</td><td>{x.trk}/{x.tr}</td><td>{x.avg == null ? "–" : x.avg.toFixed(2) + " s"}</td></tr>)}</tbody></table></div>}
  </div>;
}
