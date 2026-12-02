/** Two clips side by side, locked together: line them up at the same moment (the plant, the contact, the platform),
 * then play, slow down or step frame by frame and both move as one. A good rep next to a bad one, or the same
 * player in set 1 and set 4. */
import { useEffect, useRef, useState } from "react";
import type { FilmItem } from "../../film/session";
import { clock } from "../../film/clips";

export function ClipCompare({ src, items, onClose }: { src: string; items: FilmItem[]; onClose: () => void }) {
  const [a, setA] = useState(items[0]?.id || ""), [b, setB] = useState(items[1]?.id || items[0]?.id || "");
  const A = items.find((x) => x.id === a)!, B = items.find((x) => x.id === b)!;
  const va = useRef<HTMLVideoElement>(null), vb = useRef<HTMLVideoElement>(null);
  const [rate, setRate] = useState(0.5), [playing, setPlaying] = useState(false), [ta, setTa] = useState(0);
  // the lock: B's time = A's time + offset; starts with both clips at their starts
  const [offset, setOffset] = useState(0), [locked, setLocked] = useState(false);
  useEffect(() => { setOffset((B?.start || 0) - (A?.start || 0)); setLocked(false); const x = va.current, y = vb.current; if (x && A) x.currentTime = A.start; if (y && B) y.currentTime = B.start; setTa(A?.start || 0); }, [a, b]);
  useEffect(() => {
    const x = va.current, y = vb.current; if (!x || !y) return;
    x.playbackRate = rate; y.playbackRate = rate;
    if (!playing) { x.pause(); y.pause(); return; }
    x.play().catch(() => {}); y.play().catch(() => {});
    let raf = 0;
    const tick = () => {
      if (x.currentTime >= A.end) { x.currentTime = A.start; y.currentTime = A.start + offset; }
      // keep B on A's clock: nudge when they drift more than a frame
      const want = x.currentTime + offset; if (Math.abs(y.currentTime - want) > 0.04) y.currentTime = want;
      setTa(x.currentTime); raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, rate, offset, a, b]);
  const seekA = (t: number) => { const x = va.current, y = vb.current; if (!x || !y) return; setPlaying(false); x.currentTime = t; y.currentTime = t + offset; setTa(t); };
  const step = (d: number) => seekA(Math.max(A.start, Math.min(A.end, (va.current?.currentTime || 0) + d / 30)));
  const nudgeB = (d: number) => { const y = vb.current; if (!y) return; setPlaying(false); y.currentTime += d / 30; };
  const lock = () => { const x = va.current, y = vb.current; if (!x || !y) return; setOffset(y.currentTime - x.currentTime); setLocked(true); };
  const pick = (v: string, set: (s: string) => void, label: string) => <select className="input" value={v} onChange={(e) => set(e.target.value)} aria-label={label}>{items.map((it) => <option key={it.id} value={it.id}>{it.label} ({clock(it.start)})</option>)}</select>;
  if (!A || !B) return null;
  return <div className="fr-tele" role="dialog" aria-modal="true" aria-label="Compare two clips">
    <div className="fr-tele-in cmp">
      <div className="cmp-grid">
        <figure><figcaption>{pick(a, setA, "Left clip")}</figcaption><video ref={va} src={src} muted playsInline preload="auto" /></figure>
        <figure><figcaption>{pick(b, setB, "Right clip")}</figcaption><video ref={vb} src={src} muted playsInline preload="auto" />
          {!locked && <div className="cmp-nudge"><button className="btn sm" onClick={() => nudgeB(-1)} aria-label="Right clip back one frame">‹|</button><span className="small">Line this one up</span><button className="btn sm" onClick={() => nudgeB(1)} aria-label="Right clip forward one frame">|›</button></div>}</figure>
      </div>
      <div className="fr-tele-bar">
        <p className="small muted" style={{ margin: 0 }}>{locked ? "Locked together. Play, slow down or step: both move as one." : "Step the left clip to a moment (the contact, say), step the right clip to the same moment, then lock them."}</p>
        <div className="row">
          <button className="btn sm primary" onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play both"}</button>
          <button className="btn sm ghost" onClick={() => step(-1)} aria-label="Both back one frame">‹|</button>
          <input type="range" min={A.start} max={A.end} step={0.01} value={Math.max(A.start, Math.min(A.end, ta))} onChange={(e) => seekA(+e.target.value)} aria-label="Time in the left clip" style={{ flex: 1 }} />
          <button className="btn sm ghost" onClick={() => step(1)} aria-label="Both forward one frame">|›</button>
          <div className="seg sm" role="group" aria-label="Speed">{[0.25, 0.5, 1].map((r) => <button key={r} aria-pressed={rate === r} onClick={() => setRate(r)}>{r}×</button>)}</div>
        </div>
        <div className="row"><button className="btn sm" aria-pressed={locked} onClick={locked ? () => setLocked(false) : lock}>{locked ? "Unlock to line up again" : "Lock them together here"}</button><span className="grow" /><button className="btn sm" onClick={onClose}>Done</button></div>
      </div>
    </div>
  </div>;
}
