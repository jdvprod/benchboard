/** FloorCall Live › Scoreboard: keep score for any game, no account and no team needed. Tap a side for a point; sets,
 * the serve, set and match point, timeouts and side switches follow the rules. Big enough to hold up for the gym.
 * Kept on this phone only. */
import { useEffect, useState } from "react";
import { tr } from "../lib/i18n";
import { useWakeLock } from "../ui/wakeLock";
import { deciding, matchOver, minus, newQS, nextSet, point, pointFor, QS, resultLine, setWinner, target, timeout, won } from "./scoreRules";

const KEY = "fc-quick";
interface Saved { s: QS; hist: QS[]; swap: boolean; started: boolean }
const load = (): Saved => { try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (v?.s?.cur) return v; } catch { /* fresh */ } return { s: newQS(), hist: [], swap: false, started: false }; };

export function QuickScore() {
  const [st, setSt] = useState<Saved>(load), [copied, setCopied] = useState(false);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* private window */ } }, [st]);
  useEffect(() => { document.title = tr("Scoreboard") + " · FloorCall Live"; }, []);
  useWakeLock(st.started);
  const { s, swap } = st;
  const act = (next: QS, flip = false) => { if (next === s) return; setSt({ ...st, s: next, hist: [...st.hist, s].slice(-80), swap: flip ? !swap : swap }); try { navigator.vibrate?.(8); } catch { /* no buzz */ } };
  const undo = () => { const h = st.hist; if (!h.length) return; const prev = h[h.length - 1]; setSt({ ...st, s: prev, hist: h.slice(0, -1), swap: prev.sets.length !== s.sets.length ? !swap : swap }); };
  const inPlay = !matchOver(st.s) && (st.s.sets.length > 0 || st.s.cur[0] + st.s.cur[1] > 0);
  if (!st.started) return <Setup s={s} onStart={(n) => setSt({ s: n, hist: [], swap: false, started: true })} onBack={inPlay ? () => setSt({ ...st, started: true }) : undefined} />;
  const sw = setWinner(s), over = matchOver(s), pf = pointFor(s), w = won(s), setNo = s.sets.length + 1;
  const name = (i: 0 | 1) => (i === 0 ? s.a : s.b);
  const shown: [number, number] = over && s.sets.length ? s.sets[s.sets.length - 1] : s.cur; // the last set stays up at the end
  const sides: (0 | 1)[] = swap ? [1, 0] : [0, 1];
  const share = async () => { const text = resultLine(s); const nav: any = navigator; try { if (nav.share) { await nav.share({ text }); return; } await navigator.clipboard.writeText(text); alertOk(); } catch { /* cancelled */ } };
  const alertOk = () => { setCopied(true); setTimeout(() => setCopied(false), 1800); };
  return <div className="sbq" data-over={over || undefined}>
    <div className="sbq-top">
      <a className="sbq-home" href="#/" aria-label={tr("FloorCall Live home")}>‹</a>
      <b className="sbq-set">{over ? tr("Final") : deciding(s) ? tr("Set {n} · to {t}", { n: setNo, t: target(s) }) : tr("Set {n}", { n: setNo })}</b>
      <span className="sbq-flag" role="status">{pf ? tr(pf.kind === "match" ? "Match point {team}" : "Set point {team}", { team: name(pf.side) }) : ""}</span>
      <span className="sbq-tools">
        <button onClick={undo} disabled={!st.hist.length}>{tr("Undo")}</button>
        <button onClick={() => setSt({ ...st, swap: !swap })} aria-label={tr("Switch sides")}>⇄</button>
        <button onClick={() => setSt({ ...st, started: false })}>{tr("New")}</button>
      </span>
    </div>
    <div className="sbq-board">{sides.map((i) => <section key={i} className={"sbq-side sbq-" + (i === 0 ? "a" : "b") + (s.serve === i && !sw && !over ? " serving" : "")}>
      <button className="sbq-tap" onClick={() => act(point(s, i))} disabled={sw != null || over} aria-label={tr("Point {team}, now {n}", { team: name(i), n: s.cur[i] })}>
        <span className="sbq-name">{name(i)}{s.serve === i && !sw && !over && <i className="sbq-ball" aria-label={tr("Serving")} />}</span>
        <span className="sbq-num">{shown[i]}</span>
        <span className="sbq-sets" aria-label={tr("{n} sets won", { n: w[i] })}>{Array.from({ length: Math.ceil(s.best / 2) }, (_, k) => <i key={k} className={k < w[i] ? "on" : ""} />)}</span>
      </button>
      <div className="sbq-row">
        <button onClick={() => act(minus(s, i))} disabled={!s.cur[i] || over} aria-label={tr("Take a point off {team}", { team: name(i) })}>−1</button>
        <button onClick={() => act(timeout(s, i))} disabled={s.to_[i] >= 2 || over}>{tr("Timeout")} ({2 - s.to_[i]})</button>
      </div>
    </section>)}</div>
    {s.sets.length > 0 && <p className="sbq-past">{s.sets.map((x, k) => <span key={k}>{tr("Set {n}", { n: k + 1 })} {x[0]}-{x[1]}</span>)}</p>}
    {sw != null && !over && <div className="sbq-sheet" role="dialog" aria-label={tr("Set over")}>
      <b>{tr("{team} win set {n}, {score}", { team: name(sw), n: setNo, score: `${Math.max(...s.cur)}-${Math.min(...s.cur)}` })}</b>
      {won(nextSet(s))[sw] >= Math.ceil(s.best / 2) ? <button className="btn primary" onClick={() => act(nextSet(s))}>{tr("Finish the match")}</button>
        : <button className="btn primary" onClick={() => act(nextSet(s), true)}>{tr("Start set {n} (switch sides)", { n: setNo + 1 })}</button>}
      <button className="btn" onClick={undo}>{tr("Undo the last point")}</button>
    </div>}
    {over && <div className="sbq-sheet" role="dialog" aria-label={tr("Final")}>
      <b>{resultLine(s)}</b>
      <span className="row" style={{ gap: 8, justifyContent: "center", flexWrap: "wrap" }}><button className="btn primary" onClick={share}>{copied ? tr("Copied") : tr("Share the result")}</button><button className="btn" onClick={undo}>{tr("Undo")}</button></span>
      <a className="sbq-more" href="https://app.getfloorcall.com/">{tr("Want kills, aces and passing for every player? Coaches track it free in FloorCall.")}</a>
    </div>}
  </div>;
}

function Setup({ s, onStart, onBack }: { s: QS; onStart: (s: QS) => void; onBack?: () => void }) {
  const [a, setA] = useState(s.a), [b, setB] = useState(s.b), [best, setBest] = useState<1 | 3 | 5>(s.best), [to, setTo] = useState(s.to);
  return <div className="sbq-setup">
    <a className="sbq-home" href="#/">‹ {tr("FloorCall Live")}</a>
    <h1>{tr("Scoreboard")}</h1>
    <p className="lv-note">{tr("Keep score for any game: practice, pickup or a match. Big numbers for the gym, sets and serve handled for you. Nothing to sign up for.")}</p>
    <label>{tr("Left side")}<input value={a} maxLength={24} onChange={(e) => setA(e.target.value)} /></label>
    <label>{tr("Right side")}<input value={b} maxLength={24} onChange={(e) => setB(e.target.value)} /></label>
    <div className="sbq-pick" role="group" aria-label={tr("Format")}>{([[3, "Best of 3"], [5, "Best of 5"], [1, "One set"]] as [1 | 3 | 5, string][]).map(([k, l]) => <button key={k} aria-pressed={best === k} onClick={() => setBest(k)}>{tr(l)}</button>)}</div>
    <div className="sbq-pick" role="group" aria-label={tr("Sets to")}>{[25, 21, 15].map((k) => <button key={k} aria-pressed={to === k} onClick={() => setTo(k)}>{tr("To {n}", { n: k })}</button>)}</div>
    <p className="lv-note">{best > 1 ? tr("Win by two. The deciding set goes to 15.") : tr("Win by two.")}</p>
    <button className="btn primary sbq-go" onClick={() => onStart(newQS({ a: a.trim() || "Home", b: b.trim() || "Away", best, to, last: Math.min(15, to) }))}>{tr(onBack ? "Start a new match" : "Start")}</button>
    {onBack && <button className="btn sbq-go" onClick={onBack}>{tr("Back to the game ({score})", { score: `${s.cur[0]}-${s.cur[1]}` })}</button>}
  </div>;
}
