/** The team's playbook on FloorCall Live: plays, formations and drawing boards the coaches chose to share. Signed-in
 * players and families pick their position to see it highlighted, run the plays, and see where to stand in every
 * rotation. Read only: nobody here adds or changes plays. They can ask the coaches for a few set things (walk us
 * through this, a drill for passing), with no free text and no replies, so messages stay one way. */
import { useEffect, useState } from "react";
import { cloudAvailable, currentUser, rpc } from "../cloud/client";
import { MiniAuth } from "../cloud/MiniAuth";
import { tr } from "../lib/i18n";
import { cleanPlays, Play } from "../sports/volleyball/playbook";
import { Court3D } from "../ui/Court3D";
import { PlayBar } from "../ui/PlayBar";
import { ballFor, hasMotion, pegsAt, usePlayClock } from "../ui/playClock";
import { svgToPng } from "../lib/svgPng";

type Pt = [number, number];
interface Stroke { tool: "pen" | "arrow" | "dot" | "hl"; color: string; pts: Pt[] }
interface Tok { k: string; num: string; pos: string; lib?: boolean }
type Phase = "receive" | "serve" | "base";
interface Shared { boards?: Partial<Record<"def" | "hit" | "serve", Stroke[]>>; form?: Record<Phase, Record<string, Pt>[]> & { toks: Tok[][] } }

export const POSITIONS: [string, string][] = [["S", "Setter"], ["OH", "Outside"], ["MB", "Middle"], ["OPP", "Opposite"], ["L", "Libero"], ["DS", "Defensive specialist"]];
/** a play spot's role (S, OH, MB, RS, L, DS) or a player's position (OPP for the right side) is "you" */
export const isPos = (role: string | undefined, me: string) => !!me && !!role && (role === me || (me === "OPP" && role === "RS") || (me === "RS" && role === "OPP"));
const POS_KEY = "fc-live-pos", NUM_KEY = "fc-live-num";
const loadPos = () => { try { return localStorage.getItem(POS_KEY) || ""; } catch { return ""; } };
const loadNum = () => { try { return localStorage.getItem(NUM_KEY) || ""; } catch { return ""; } };
const SPOT: Record<string, string> = { "1": "back right", "2": "front right", "3": "front middle", "4": "front left", "5": "back left", "6": "back middle" };
const PHASES: [Phase, string][] = [["receive", "Serve receive"], ["serve", "Serving"], ["base", "Base defense"]];
const BOARDS: ["def" | "hit" | "serve", string][] = [["def", "Defense"], ["hit", "Attack"], ["serve", "Serve"]];
const SKILLS = ["Serving", "Passing", "Setting", "Hitting", "Blocking", "Defense"];

function useAsks(code: string, signed: boolean) {
  const [mine, setMine] = useState<Set<string> | null>(null), [err, setErr] = useState("");
  useEffect(() => { if (!signed || !cloudAvailable()) return; rpc("requests_mine", { c: code }).then((d) => setMine(new Set(Array.isArray(d) ? d : []))).catch(() => setMine(null)); }, [code, signed]);
  const toggle = (kind: string, ref: string) => {
    if (!mine) return; const key = kind + "/" + ref, on = !mine.has(key), next = new Set(mine); if (on) next.add(key); else next.delete(key);
    setMine(next); setErr("");
    rpc("request_send", { c: code, kind, ref, take: on }).catch((e) => { setMine(mine); setErr(e?.message || tr("Couldn't send that. Check your connection.")); });
  };
  return { ready: !!mine, has: (kind: string, ref: string) => !!mine?.has(kind + "/" + ref), toggle, err };
}
type Asks = ReturnType<typeof useAsks>;

function Ask({ asks, kind, refId, label }: { asks: Asks; kind: string; refId: string; label: string }) {
  if (!asks.ready) return null;
  const on = asks.has(kind, refId);
  return <button className={"lv-ask" + (on ? " on" : "")} aria-pressed={on} onClick={() => asks.toggle(kind, refId)}>{on ? "✓ " + tr("Asked") + ": " : ""}{label}</button>;
}

export function TeamPlays({ code, team }: { code: string; team: string }) {
  const [, bump] = useState(0), [plays, setPlays] = useState<Play[] | null>(null), [shared, setShared] = useState<Shared>({}), signed = !!currentUser();
  const [pos, setPosS] = useState(loadPos), [num, setNumS] = useState(loadNum), [view, setView] = useState<"plays" | "form" | "boards">("plays");
  const asks = useAsks(code, signed);
  const keep = (k: string, v: string) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } };
  const setPos = (p: string) => { setPosS(p); keep(POS_KEY, p); setNumS(""); keep(NUM_KEY, ""); };
  const setNum = (n: string) => { setNumS(n); keep(NUM_KEY, n); };
  useEffect(() => {
    if (!signed || !cloudAvailable()) return;
    rpc("plays_by_code", { c: code }).then((d) => setPlays(cleanPlays(d))).catch(() => setPlays([]));
    rpc("boards_by_code", { c: code }).then((d) => setShared(d && typeof d === "object" ? d : {})).catch(() => setShared({}));
  }, [code, signed]);
  if (!cloudAvailable()) return null;
  if (!signed) return <section className="lv-card lv-plays"><div className="lv-h"><h2>{tr("Playbook")}</h2></div>
    <p className="lv-note">{tr("{team}'s coaches share plays here for players and families. Sign in or create a free account to see them.", { team })}</p>
    <MiniAuth kind="athlete" title={tr("See the team's plays")} onIn={() => bump((x) => x + 1)} t={tr} /></section>;
  if (!plays) return <p className="lv-empty">{tr("Loading…")}</p>;
  const boards = BOARDS.filter(([k]) => Array.isArray(shared.boards?.[k])), form = shared.form && Array.isArray(shared.form.toks) && shared.form.toks.length === 6 ? shared.form : null;
  const views = ([["plays", "Plays"], ["form", "Where to stand"], ["boards", "Boards"]] as const).filter(([k]) => k === "plays" ? plays.length > 0 : k === "form" ? !!form : boards.length > 0);
  const cur = views.some(([k]) => k === view) ? view : views[0]?.[0];
  // two outsides, two middles: which jersey is yours (from the formations the coach shared; numbers only)
  const nums = form && pos ? [...new Set(form.toks.flat().filter((x) => isPos(x.pos, pos) && x.num).map((x) => x.num))].sort((a, b) => +a - +b) : [];
  const myNum = nums.length > 1 && nums.includes(num) ? num : "";
  return <>
    <section className="lv-card lv-pos">
      <div className="lv-h"><h2>{tr("Your position")}</h2>{pos && <button className="lv-link" onClick={() => setPos("")}>{tr("Clear")}</button>}</div>
      <div className="lv-play-pick" role="group" aria-label={tr("Your position")}>{POSITIONS.map(([k, l]) => <button key={k} aria-pressed={pos === k} onClick={() => setPos(pos === k ? "" : k)}>{tr(l)}</button>)}</div>
      {nums.length > 1 && <div className="lv-num"><span>{tr("Which number are you?")}</span><div className="lv-play-pick" role="group" aria-label={tr("Your number")}>{nums.map((n) => <button key={n} aria-pressed={myNum === n} onClick={() => setNum(myNum === n ? "" : n)}>#{n}</button>)}</div></div>}
      <p className="lv-note">{pos ? tr("You're highlighted on every play and rotation.") : tr("Pick yours and it's highlighted on every play and rotation.")}</p>
    </section>
    {!views.length ? <section className="lv-card lv-plays"><div className="lv-h"><h2>{tr("Playbook")}</h2></div><p className="lv-note">{tr("The coaches haven't shared any plays yet.")}</p></section>
      : <>
        {views.length > 1 && <div className="lv-seg" role="tablist" aria-label={tr("Playbook")}>{views.map(([k, l]) => <button key={k} role="tab" aria-selected={cur === k} onClick={() => setView(k)}>{tr(l)}</button>)}</div>}
        {cur === "plays" && <PlaysView plays={plays} team={team} pos={pos} asks={asks} />}
        {cur === "form" && form && <FormView form={form} pos={pos} num={myNum} asks={asks} />}
        {cur === "boards" && <BoardsView shared={shared} boards={boards} team={team} asks={asks} />}
      </>}
    {asks.ready && <section className="lv-card lv-asks">
      <div className="lv-h"><h2>{tr("Ask the coaches")}</h2></div>
      <p className="lv-note">{tr("Want more work on something? Tap it and the coaches see it. They can't reply here; they'll cover it at practice.")}</p>
      <div className="lv-ask-row">{SKILLS.map((s) => <Ask key={s} asks={asks} kind="drill" refId={s} label={tr("A drill for {skill}", { skill: tr(s).toLowerCase() })} />)}</div>
    </section>}
    {asks.err && <p className="lv-err" role="alert">{asks.err}</p>}
  </>;
}

function PlaysView({ plays, team, pos, asks }: { plays: Play[]; team: string; pos: string; asks: Asks }) {
  const [i, setI] = useState(0), current = plays[Math.min(i, plays.length - 1)], clock = usePlayClock(current);
  const play = current, k = clock.k, running = clock.playing;
  const pegs = pegsAt(play, k, k === 0).map((p, n) => ({ ...p, hl: isPos(play.spots[n]?.r, pos) }));
  const mine = play.spots.filter((s) => isPos(s.r, pos)).map((s) => s.name);
  return <section className="lv-card lv-plays">
    <div className="lv-h"><h2>{tr("Playbook")}</h2><span className="lv-note">{plays.length} {tr(plays.length === 1 ? "play" : "plays")}</span></div>
    <div className="lv-play-pick" role="group" aria-label={tr("Plays")}>{plays.map((p, n) => <button key={p.id + n} aria-pressed={n === i} onClick={() => { clock.reset(); setI(n); }}>{p.name}</button>)}</div>
    <Court3D pegs={pegs} ball={ballFor(play, k)} label={`${play.name}: ${play.spots.map((s) => s.name).join(", ")}`} />
    {pos && <p className={"lv-you" + (mine.length ? "" : " none")}>{mine.length ? tr("You: {spots}. Watch the highlighted player.", { spots: mine.join(", ") }) : tr("Your position isn't in this play.")}</p>}
    <div className="lv-play-bar"><b>{play.name}</b><span className="row" style={{ gap: 6 }}><button className="btn" disabled={running} onClick={async () => {
      const svg = document.querySelector<SVGSVGElement>(".lv-plays .c3d"); if (!svg) return;
      try { const b = await svgToPng(svg, 2, "#0B1117", { title: play.name, sub: team.toUpperCase() }), name = `${play.name}.png`.replace(/[^\w\- .]+/g, ""), file = new File([b], name, { type: "image/png" }), nav: any = navigator;
        if (nav.canShare?.({ files: [file] })) { try { await nav.share({ files: [file], title: play.name }); return; } catch { /* save instead */ } }
        const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      } catch { /* picture not available in this browser */ }
    }}>{tr("Save picture")}</button></span></div>
    <PlayBar clock={clock} disabled={!hasMotion(play)} t={tr} />
    {play.note && <p className="lv-play-note">{play.note}</p>}
    <div className="lv-ask-row"><Ask asks={asks} kind="walk" refId={play.name.slice(0, 80)} label={tr("Walk us through it")} /><Ask asks={asks} kind="rep" refId={play.name.slice(0, 80)} label={tr("Run it in practice")} /></div>
  </section>;
}

const VB = { x: -1.5, y: 7.8, w: 12, h: 12.4 };
function FormView({ form, pos, num, asks }: { form: NonNullable<Shared["form"]>; pos: string; num: string; asks: Asks }) {
  const [phase, setPhase] = useState<Phase>("receive"), [rot, setRot] = useState(1);
  const isMe = (p: string, _pos: string, n?: string) => isPos(p, pos) && (!num || n === num);
  const toks = form.toks[rot - 1] || [], spots = form[phase]?.[rot - 1] || {}, base = form.base?.[rot - 1] || {};
  const mine = toks.filter((x) => isMe(x.pos, pos, x.num));
  const serveRot = pos ? [1, 2, 3, 4, 5, 6].filter((r) => { const s1 = form.toks[r - 1]?.find((x) => x.k === "1"); return !!s1 && isMe(s1.pos, pos, s1.num); }) : [];
  const phaseName = PHASES.find((p) => p[0] === phase)![1];
  return <section className="lv-card lv-form">
    <div className="lv-h"><h2>{tr("Where to stand")}</h2></div>
    <div className="lv-play-pick" role="group" aria-label={tr("Phase")}>{PHASES.map(([k, l]) => <button key={k} aria-pressed={phase === k} onClick={() => setPhase(k)}>{tr(l)}</button>)}</div>
    <div className="lv-play-pick lv-rots" role="group" aria-label={tr("Rotation")}>{[1, 2, 3, 4, 5, 6].map((r) => <button key={r} aria-pressed={rot === r} onClick={() => setRot(r)}>{tr("R{n}", { n: r })}</button>)}</div>
    <svg className="lv-formsvg" viewBox={`${VB.x} ${VB.y} ${VB.w} ${VB.h}`} role="img" aria-label={tr("Rotation {n}", { n: rot }) + ", " + tr(phaseName)}>
      <defs><marker id="lv-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="var(--muted)" /></marker></defs>
      <rect x={VB.x} y={VB.y} width={VB.w} height={VB.h} fill="var(--surface-2)" />
      <rect x={0} y={9} width={9} height={9} fill="var(--us-soft)" />
      <line x1={0} y1={12} x2={9} y2={12} stroke="var(--ink)" strokeWidth={0.06} />
      <rect x={0} y={9} width={9} height={9} fill="none" stroke="var(--ink)" strokeWidth={0.07} />
      <line x1={-0.6} y1={9} x2={9.6} y2={9} stroke="var(--ink)" strokeWidth={0.18} />
      <text x={9.75} y={8.75} fontSize={0.38} fill="var(--muted)">{tr("NET")}</text>
      {phase !== "base" && toks.map((x) => { const a = spots[x.k], b = base[x.k]; if (!a || !b || Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.4) return null;
        return <line key={"m" + x.k} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--muted)" strokeWidth={isMe(x.pos, pos, x.num) ? 0.1 : 0.05} strokeDasharray=".18 .14" markerEnd="url(#lv-arr)" opacity={isMe(x.pos, pos, x.num) ? 0.95 : 0.45} />; })}
      {toks.map((x) => { const s = spots[x.k] || [4.5, 13], me = isMe(x.pos, pos, x.num), server = phase === "serve" && x.k === "1";
        return <g key={x.k} className={"lv-tok" + (me ? " me" : "") + (x.lib ? " lib" : "")} transform={`translate(${s[0]} ${s[1]})`}>
          {me && <circle r={1} fill="none" stroke="var(--ball-yellow)" strokeWidth={0.16} />}
          <circle r={0.66} fill={me ? "var(--ball-yellow)" : x.lib ? "var(--surface)" : server ? "var(--accent)" : "var(--bar)"} stroke="var(--us)" strokeWidth={x.lib ? 0.1 : 0.07} strokeDasharray={x.lib ? ".2 .12" : undefined} />
          <text y={0.2} textAnchor="middle" fontSize={0.6} fontWeight={700} fontFamily="var(--display)" fill={me ? "#0B1B26" : x.lib ? "var(--ink)" : server ? "var(--accent-ink)" : "var(--bar-ink)"}>{x.num || "?"}</text>
          <text y={1.25} textAnchor="middle" fontSize={0.46} fontWeight={me ? 800 : 600} fill="var(--ink)" className="lv-tok-l">{me ? tr("You") + " · " + x.pos : x.pos}</text>
        </g>; })}
    </svg>
    {pos ? <p className={"lv-you" + (mine.length ? "" : " none")}>{mine.length
      ? (mine.length === 1 ? tr("Rotation {n}: you start in position {p} ({where}).", { n: rot, p: mine[0].k, where: tr(SPOT[mine[0].k]) })
        : tr("Rotation {n}: your position starts in {list}. Pick your number above to see just you.", { n: rot, list: mine.map((x) => `#${x.num || "?"} ${tr("in")} ${x.k} (${tr(SPOT[x.k])})`).join(", ") }))
        + (phase !== "base" && mine.some((x) => { const a = spots[x.k], b = base[x.k]; return !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1]) >= 0.4; }) ? " " + tr("The dashed arrow is where you go after the serve.") : "")
      : tr("Your position isn't on the court in this rotation.")}{serveRot.length ? " " + tr("You serve in rotation {list}.", { list: serveRot.join(", ") }) : ""}</p>
      : <p className="lv-note">{tr("Pick your position above to see where you stand.")}</p>}
    <div className="lv-ask-row"><Ask asks={asks} kind="form" refId={`${phaseName} R${rot}`} label={tr("Go over this rotation")} /></div>
  </section>;
}

const MARK: Record<string, string> = { warn: "#FFC23D", good: "#34D399", bad: "#FF5A5F" };
const pen = (c: string) => (c.startsWith("#") || c.startsWith("rgb") ? c : MARK[c] || `var(--${/^[a-z-]+$/.test(c) ? c : "ink"})`);
function StrokeSvg({ s }: { s: Stroke }) {
  const p = (s.pts || []).filter((q) => Array.isArray(q) && q.length >= 2 && isFinite(q[0]) && isFinite(q[1])), c = pen(String(s.color || "ink"));
  if (!p.length) return null;
  if (s.tool === "dot") return <circle cx={p[0][0]} cy={p[0][1]} r={0.3} fill={c} stroke="rgba(255,255,255,.85)" strokeWidth={0.06} />;
  const d = "M" + p.map((q) => q[0] + " " + q[1]).join("L") + (p.length === 1 ? "l.001 0" : "");
  const line = <path d={d} fill="none" stroke={c} strokeWidth={s.tool === "hl" ? 1.1 : 0.13} strokeLinecap="round" strokeLinejoin="round" opacity={s.tool === "hl" ? 0.32 : 1} />;
  if (s.tool !== "arrow" || p.length < 2) return line;
  const a = p[0], b = p[p.length - 1], ang = Math.atan2(b[1] - a[1], b[0] - a[0]), L = 0.6;
  return <g>{line}<path d={`M${b[0]} ${b[1]}L${b[0] - L * Math.cos(ang - 0.45)} ${b[1] - L * Math.sin(ang - 0.45)}M${b[0]} ${b[1]}L${b[0] - L * Math.cos(ang + 0.45)} ${b[1] - L * Math.sin(ang + 0.45)}`} stroke={c} strokeWidth={0.13} strokeLinecap="round" fill="none" /></g>;
}
function BoardsView({ shared, boards, team, asks }: { shared: Shared; boards: typeof BOARDS; team: string; asks: Asks }) {
  const [b, setB] = useState(boards[0][0]), name = boards.some(([k]) => k === b) ? b : boards[0][0], strokes = (shared.boards?.[name] || []).slice(0, 2000);
  const label = boards.find(([k]) => k === name)![1];
  return <section className="lv-card lv-boards">
    <div className="lv-h"><h2>{tr("Drawing boards")}</h2></div>
    {boards.length > 1 && <div className="lv-play-pick" role="group" aria-label={tr("Drawing boards")}>{boards.map(([k, l]) => <button key={k} aria-pressed={k === name} onClick={() => setB(k)}>{tr(l)}</button>)}</div>}
    <svg className="lv-boardsvg" viewBox="-1.5 -1.5 12 21" role="img" aria-label={tr("{board} board", { board: tr(label) })}>
      <rect x={-1.5} y={-1.5} width={12} height={21} fill="var(--surface-2)" />
      <rect x={0} y={0} width={9} height={9} fill="var(--them-soft)" /><rect x={0} y={9} width={9} height={9} fill="var(--us-soft)" />
      {[3, 6].map((v) => <line key={v} x1={v} y1={0} x2={v} y2={18} stroke="var(--muted)" strokeWidth={0.04} strokeDasharray=".25 .2" opacity={0.5} />)}
      <rect x={0} y={0} width={9} height={18} fill="none" stroke="var(--ink)" strokeWidth={0.07} />
      <line x1={0} y1={6} x2={9} y2={6} stroke="var(--ink)" strokeWidth={0.07} /><line x1={0} y1={12} x2={9} y2={12} stroke="var(--ink)" strokeWidth={0.07} />
      <line x1={-0.6} y1={9} x2={9.6} y2={9} stroke="var(--ink)" strokeWidth={0.16} />
      <text x={4.5} y={-0.6} textAnchor="middle" fontSize={0.55} fontWeight={600} fill="var(--them)">{tr("OPPONENT")}</text>
      <text x={4.5} y={18.95} textAnchor="middle" fontSize={0.55} fontWeight={600} fill="var(--us)">{team.toUpperCase()}</text>
      {strokes.map((s, n) => <StrokeSvg key={n} s={s} />)}
    </svg>
    {!strokes.length && <p className="lv-note">{tr("This board is empty right now.")}</p>}
    <div className="lv-ask-row"><Ask asks={asks} kind="board" refId={label} label={tr("Go over this board")} /></div>
  </section>;
}
