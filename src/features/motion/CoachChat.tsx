/** Ask the AI coach, in the motion lab: questions about the rep on screen (answered from its measured numbers) or any
 * technique question. A conversation lives only on this screen; nothing is saved. */
import { useRef, useState } from "react";
import { aiAvailable, AiError, AI_ERRORS, ask } from "../../ai/client";
import { aiOn } from "../../ai/on";
import { RichText } from "../../ui/kit";
import { coachPrompt, coachStarters, CoachCtx } from "../../motion/coachPrompt";

export function CoachChat({ ctx }: { ctx: CoachCtx }) {
  const [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [hist, setHist] = useState<{ q: string; a: string }[]>([]);
  const ctl = useRef<AbortController | null>(null);
  if (!aiOn("coach")) return null;
  const run = async (question: string) => {
    const qq = question.trim(); if (!qq || busy) return;
    if (!aiAvailable()) { setErr(AI_ERRORS.no_key); return; }
    setBusy(true); setErr(""); ctl.current = new AbortController();
    try { const r = await ask(coachPrompt(ctx, qq, hist), { tier: "default", signal: ctl.current.signal, maxTokens: 600 }); setHist((h) => h.concat({ q: qq, a: r.text })); setQ(""); }
    catch (e) { setErr(e instanceof AiError ? e.message : AI_ERRORS.upstream); }
    setBusy(false);
  };
  return <section className="card ask mo-coach" aria-label="Ask the AI coach">
    <div className="row between"><h3 style={{ margin: 0 }}>Ask the AI coach</h3>{hist.length > 0 && <button className="btn sm ghost" onClick={() => setHist([])}>Clear</button>}</div>
    <p className="small muted" style={{ margin: "4px 0 8px" }}>{ctx.rep ? "Answers come from this rep's numbers: what they mean, how to fix them, and drills to do." : "Any technique question: serving, passing, setting, hitting, blocking, defense, jumping."}</p>
    {hist.map((h, i) => <div key={i} className="ask-turn"><p className="ask-q">{h.q}</p><RichText text={h.a} /></div>)}
    <form className="row" onSubmit={(e) => { e.preventDefault(); run(q); }}>
      <input className="input grow" style={{ flexBasis: 220 }} value={q} maxLength={500} onChange={(e) => setQ(e.target.value)} placeholder={ctx.rep ? "Ask about this rep…" : "Ask a technique question…"} aria-label="Question for the AI coach" disabled={busy} />
      {busy ? <button type="button" className="btn" onClick={() => ctl.current?.abort()}>Stop</button> : <button className="btn primary" disabled={!q.trim()}>Ask</button>}
    </form>
    {!hist.length && !busy && <div className="pick" style={{ marginTop: 8 }}>{coachStarters(ctx.rep).map((x) => <button key={x} onClick={() => run(x)}>{x}</button>)}</div>}
    {busy && <p className="small muted">Thinking it through…</p>}
    {err && <p className="hint warn">{err}</p>}
    <p className="keys" style={{ marginTop: 8 }}>AI can be wrong; check big changes with your coach. For pain or an injury, stop and talk to a parent, trainer or doctor.</p>
  </section>;
}
