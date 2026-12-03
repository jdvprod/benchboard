/** Win chance, rally by rally: our chance to win the match (pool play: the set) after every point, the way it
 * looked live, with the sets marked and the rallies that swung it most. Shaded in our colour above even and theirs
 * below, like the set flow chart. Tap or hover for any point. Used on FloorCall Live and the coach's match stats. */
import { useMemo, useRef, useState } from "react";
import type { Replay } from "../sports/volleyball/engine";
import { biggestSwings, winSeries, type WinPoint } from "../sports/volleyball/winprob";
import { useWidth } from "./charts";
import "./momentum.css";

const pc = (p: number) => `${Math.round(p * 100)}%`;
export function WinChance({ R, bestOf = 5, setTo, cap, us, them, live, height = 170, describe }: {
  R: Replay; bestOf?: number; setTo?: number; cap?: number | null; us: string; them: string; live?: boolean; height?: number;
  /** what ended a rally ("Maya kill"), for the readout */
  describe?: (set: number, i: number) => string;
}) {
  const [ref, cw] = useWidth(640), [hover, setHover] = useState<number | null>(null), svg = useRef<SVGSVGElement>(null);
  const id = useMemo(() => "w" + Math.random().toString(36).slice(2, 8), []);
  const W0 = useMemo(() => winSeries(R, { bestOf, setTo, cap }), [R, bestOf, setTo, cap]);
  const pool = bestOf % 2 === 0, val = (p: WinPoint) => (pool ? p.pSet : p.pMatch!);
  if (W0.pts.length < 2) return null;
  // the line starts at the match's opening chance (or even, in pool play) and moves with every rally
  const pts = W0.pts, ys0 = [W0.start ?? 0.5, ...pts.map(val)];
  const W = Math.max(260, cw), narrow = W < 520, H = narrow ? Math.min(height, 150) : height, L = narrow ? 32 : 38, Rr = narrow ? 12 : 16, T = 16, B = 24;
  const x = (i: number) => L + (i * (W - L - Rr)) / Math.max(1, ys0.length - 1), y = (p: number) => T + (1 - p) * (H - T - B), mid = y(0.5);
  const line = ys0.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p).toFixed(1)}`).join("");
  const area = `${line}L${x(ys0.length - 1).toFixed(1)},${mid.toFixed(1)}L${x(0).toFixed(1)},${mid.toFixed(1)}Z`;
  const starts = pts.map((p, i) => (p.i === 0 && i > 0 ? i : -1)).filter((i) => i > 0);
  const swings = biggestSwings(pts, 3).filter((p) => Math.abs(p.swing) >= 0.04);
  const over = R.matchOver, nowP = pool ? W0.now.pSet ?? val(pts[pts.length - 1]) : W0.now.pMatch ?? val(pts[pts.length - 1]);
  // for a finished match: how low the winner's chance got (the comeback, if there was one)
  const won = over ? (R.wonUs > R.wonThem ? "us" : R.wonThem > R.wonUs ? "them" : null) : null;
  const low = won ? ys0.reduce((m, p, i) => { const v = won === "us" ? p : 1 - p; return v < m.v ? { v, i } : m; }, { v: 2, i: 0 }) : null;
  const pick = (clientX: number) => { const r = svg.current?.getBoundingClientRect(); if (!r) return; const px = ((clientX - r.left) / r.width) * W; setHover(Math.max(1, Math.min(ys0.length - 1, Math.round(((px - L) / (W - L - Rr)) * (ys0.length - 1))))); };
  const hp = hover != null ? pts[hover - 1] : null;
  const what = pool ? "the set" : "the match";
  const label = `${us}'s chance to win ${what}, rally by rally${over ? "" : `: now ${pc(nowP)}`}.`;
  return <div className="wp" ref={ref}>
    <div className="wp-head">
      {!over && <div className="wp-now"><b className="num">{pc(nowP)}</b><span>{us} to win {what}</span></div>}
      {!over && <div className="wp-bar" aria-hidden="true"><i style={{ width: pc(nowP) }} /></div>}
      {over && low && won && <p className="wp-note">{low.v < 0.3 ? <>{won === "us" ? us : them} came back from <b>{pc(low.v)}</b>{low.i > 0 ? <> at {pts[low.i - 1].us}–{pts[low.i - 1].them} in set {pts[low.i - 1].set}</> : null}.</> : <>{won === "us" ? us : them} were never below <b>{pc(low.v)}</b>.</>}</p>}
    </div>
    <svg ref={svg} className="mo-svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label}
      onPointerMove={(e) => pick(e.clientX)} onPointerDown={(e) => pick(e.clientX)} onPointerLeave={(e) => { if (e.pointerType === "mouse") setHover(null); }}>
      <defs>
        <clipPath id={id + "u"}><rect x={0} y={0} width={W} height={mid} /></clipPath>
        <clipPath id={id + "t"}><rect x={0} y={mid} width={W} height={H - mid} /></clipPath>
        <linearGradient id={id + "gu"} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--us)" stopOpacity="0.4" /><stop offset="1" stopColor="var(--us)" stopOpacity="0.05" /></linearGradient>
        <linearGradient id={id + "gt"} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--them)" stopOpacity="0.05" /><stop offset="1" stopColor="var(--them)" stopOpacity="0.36" /></linearGradient>
      </defs>
      {[1, 0.75, 0.5, 0.25, 0].map((v) => <g key={v} className="mo-grid"><line x1={L} x2={W - Rr} y1={y(v)} y2={y(v)} className={v === 0.5 ? "zero" : ""} /><text x={L - 6} y={y(v) + 3.5} textAnchor="end">{pc(v)}</text></g>)}
      {starts.map((i) => <g key={i} className="mo-to"><line x1={x(i)} x2={x(i)} y1={T - 4} y2={H - B} /><text x={x(i) + 3} y={T - 6} textAnchor="start">Set {pts[i].set}</text></g>)}
      <path d={area} fill={`url(#${id}gu)`} clipPath={`url(#${id}u)`} />
      <path d={area} fill={`url(#${id}gt)`} clipPath={`url(#${id}t)`} />
      <path d={line} className="mo-line us" clipPath={`url(#${id}u)`} />
      <path d={line} className="mo-line them" clipPath={`url(#${id}t)`} />
      {swings.map((p) => { const i = pts.indexOf(p) + 1; return <circle key={"s" + i} cx={x(i)} cy={y(ys0[i])} r={4} className={"wp-swing " + p.w} />; })}
      {live && !over && <circle key={"p" + ys0.length} cx={x(ys0.length - 1)} cy={y(ys0[ys0.length - 1])} r={4.5} className={"mo-pulse " + pts[pts.length - 1].w} />}
      {hp && <g className="mo-hover"><line x1={x(hover!)} x2={x(hover!)} y1={T - 4} y2={H - B} /><circle cx={x(hover!)} cy={y(ys0[hover!])} r={5} className={hp.w} /></g>}
      <text x={L} y={H - 6} className="mo-axis">Start</text>
      <text x={W - Rr} y={H - 6} textAnchor="end" className="mo-axis">{over ? "Final" : "Now"}</text>
    </svg>
    <div className="mo-read" aria-live="polite">{hp ? <><b className="num">{pc(val(hp))}</b><span>Set {hp.set}, {hp.us}–{hp.them} · <i className={"mo-sw " + hp.w} />{describe?.(hp.set, hp.i) || `${hp.w === "us" ? us : them} point`} ({hp.swing >= 0 ? "+" : "−"}{Math.abs(Math.round(hp.swing * 100))})</span></>
      : <span className="mo-hint">Tap the chart to see any point.</span>}</div>
    {swings.length > 0 && <div className="wp-swings"><span className="small muted">Biggest swings</span>
      <ol>{swings.map((p) => <li key={p.set + ":" + p.i}><i className={"mo-sw " + p.w} /><span>Set {p.set}, {p.us}–{p.them}: {describe?.(p.set, p.i) || `${p.w === "us" ? us : them} point`}</span><b className="num">{p.swing >= 0 ? "+" : "−"}{Math.abs(Math.round(p.swing * 100))}% for {us}</b></li>)}</ol></div>}
    <p className="wp-how small muted">From each team's side-out rate in this match so far: on rally scoring, that decides who wins from any score.</p>
  </div>;
}
