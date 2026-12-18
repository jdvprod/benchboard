/** Film Room → Tag attacks: step through every attack with the video and tag the set (go, high, back, pipe, slide,
 *  quick, dump), how many blockers were up and the shot. Optional, and done after the match, so live tracking stays
 *  fast. The tags feed the season film search ("Maya's pipes off a 2 pass") and its breakdowns. */
import { useEffect, useMemo, useState } from "react";
import { eventsOf, playerName, replaceEvent, team, toast } from "../../data/store";
import type { Match } from "../../data/model";
import { ATTACK_TYPES, AttackType, BLOCKS, LogEntry, MatchEvent, Replay, Shot, SHOTS } from "../../sports/volleyball/engine";
import { Card, plural } from "../../ui/kit";
import { FilmTiming, videoTime } from "../../film/clips";
import { logText } from "../track/Tracker";

const ATK = new Set(["K", "KT", "AE", "AB", "TA"]);
type Tags = { at?: AttackType; bl?: 0 | 1 | 2 | 3; sh?: Shot };
const KEYS: Record<string, AttackType> = { g: "go", h: "high", b: "back", p: "pipe", s: "slide", q: "quick", d: "dump" };

export function AttackTags({ m, R, T, onSeek }: { m: Match; R: Replay; T: FilmTiming; onSeek: (t: number) => void }) {
  const t = team()!;
  const all = useMemo(() => R.log.filter((l) => l.kind === "stat" && ATK.has(l.t) && !!l.p) as Extract<LogEntry, { kind: "stat" }>[], [R]);
  const [only, setOnly] = useState(true);
  const list = only ? all.filter((l) => !l.at && l.bl == null && !l.sh) : all;
  const [i, setI] = useState(0);
  const cur = list[Math.min(i, list.length - 1)];
  const [tags, setTags] = useState<Tags>({});
  useEffect(() => { setTags(cur ? { at: cur.at, bl: cur.bl, sh: cur.sh } : {}); if (cur && m.video) onSeek(Math.max(0, videoTime(T, cur.id) - 4)); }, [cur?.id]);
  const done = all.filter((l) => l.at || l.bl != null || l.sh).length;
  const save = () => {
    if (!cur) return;
    const changed = tags.at !== cur.at || tags.bl !== cur.bl || tags.sh !== cur.sh;
    if (changed) { const e = eventsOf(m.id).find((x) => x.id === cur.id) as MatchEvent | undefined; if (e) replaceEvent(m.id, e, { at: tags.at, bl: tags.bl, sh: tags.sh }); }
    // the list shrinks by one when only untagged attacks show; otherwise move on
    if (!only || !changed) setI((x) => Math.min(x + 1, list.length - 1));
    if (only && changed && i >= list.length - 1) toast("Every attack is tagged.");
  };
  const back = () => setI((x) => Math.max(0, x - 1));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const k = e.key.toLowerCase();
      if (KEYS[k]) { e.preventDefault(); setTags((x) => ({ ...x, at: x.at === KEYS[k] ? undefined : KEYS[k] })); }
      else if (/^[0-3]$/.test(k)) { e.preventDefault(); const n = +k as 0 | 1 | 2 | 3; setTags((x) => ({ ...x, bl: x.bl === n ? undefined : n })); }
      else if (k === "o" || k === "w") { e.preventDefault(); const v: Shot = k === "o" ? "off" : "hard"; setTags((x) => ({ ...x, sh: x.sh === v ? undefined : v })); }
      else if (k === "enter" || k === "n") { e.preventDefault(); save(); }
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  });
  return <Card title="Tag attacks" className="at-tag">
    <p className="small muted" style={{ marginTop: 0 }}>Step through each swing with the video and tag the set, the block and the shot. Then search the season for things like “Maya's pipes off a 2 pass” or “kills against a double block”. Everything here is optional.</p>
    <div className="row"><span className="small"><b>{done}</b> of {plural(all.length, "attack")} tagged</span>
      <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={only} onChange={(e) => { setOnly(e.target.checked); setI(0); }} /> Only untagged</label></div>
    {!all.length ? <p className="empty">No attacks in this match yet.</p> : !cur ? <p className="empty">Every attack is tagged. Untick “Only untagged” to change any of them.</p> : <>
      <div className="at-now" aria-live="polite"><b>{logText(cur, m, t.name)}</b><span className="small muted">Set {cur.set} · {cur.us}–{cur.them}{cur.cx ? ` · ${({ P3: "off a 3 pass", P2: "off a 2 pass", P1: "off a 1 pass", DIG: "in transition", FREE: "off a free ball", OTH: "scramble" } as any)[cur.cx]}` : ""} · {Math.min(i, list.length - 1) + 1} of {list.length}</span></div>
      <Chips label="Set" opts={ATTACK_TYPES} v={tags.at} on={(v) => setTags((x) => ({ ...x, at: x.at === v ? undefined : v }))} />
      <Chips label="Blockers up" opts={BLOCKS} v={tags.bl} on={(v) => setTags((x) => ({ ...x, bl: x.bl === v ? undefined : v }))} />
      <Chips label="Shot" opts={SHOTS} v={tags.sh} on={(v) => setTags((x) => ({ ...x, sh: x.sh === v ? undefined : v }))} />
      <div className="row"><button className="btn" onClick={back} disabled={i === 0}>Back</button><button className="btn" onClick={() => m.video && onSeek(Math.max(0, videoTime(T, cur.id) - 4))} disabled={!m.video}>Replay</button><button className="btn primary" onClick={save}>Save and next</button></div>
      <p className="keys small muted">Keys: <b>G</b> go · <b>H</b> high · <b>B</b> back set · <b>P</b> pipe · <b>S</b> slide · <b>Q</b> quick · <b>D</b> dump · <b>0–3</b> blockers · <b>W</b> hard · <b>O</b> off-speed · <b>Enter</b> next{playerName(cur.p!) ? "" : ""}</p>
    </>}
  </Card>;
}

function Chips<V extends string | number>({ label, opts, v, on }: { label: string; opts: [V, string][]; v: V | undefined; on: (v: V) => void }) {
  return <div className="at-row" role="group" aria-label={label}><span className="label">{label}</span><div className="sf-chips">{opts.map(([k, l]) => <button key={String(k)} aria-pressed={v === k} onClick={() => on(k)}>{l}</button>)}</div></div>;
}
