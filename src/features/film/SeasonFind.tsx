/** Film Room home → Search all your film: one question across every match ("Maya's kills vs Buchanan",
 * "aces in the last 3 matches"), with the clips back to back and a highlight video for one player. */
import { aiOn } from "../../ai/on";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LogEntry } from "../../sports/volleyball/engine";
import { eventsOf, matchesOf, opponentsOf, player, replayOf, teamPlayers, todayISO } from "../../data/store";
import { Card, fmtDate, plural } from "../../ui/kit";
import { ClipPlayer } from "../../ui/ClipPlayer";
import { ReelMaker } from "../../film/ReelMaker";
import { go } from "../../app/router";
import { Clip, clipsFrom, clock, filmTiming, videoTime } from "../../film/clips";
import { aiQueryPrompt, AT_SPLITS, attackLine, BL_SPLITS, cleanAiQuery, ClipQuery, CTX_SPLITS, isAttackQuery, parseQuery, QueryPlayer } from "../../film/query";
import { inScope, parseScope, Scope, scoutHitters, searchSeason, seasonBest } from "../../film/library";
import { setUi, ui } from "../../app/ui";
import { aiAvailable, askJson } from "../../ai/client";
import { describe, label, resolve } from "./words";

export function SeasonFind() {
  const all = matchesOf().filter((m) => m.kind === "match");
  // replay every match a few at a time while the browser is idle, so the first search is as quick as the rest
  useEffect(() => {
    let i = 0, stop = false; const idle: (f: () => void) => void = (window as any).requestIdleCallback ? (f) => (window as any).requestIdleCallback(f, { timeout: 500 }) : (f) => setTimeout(f, 30);
    const step = () => { if (stop) return; const end = Math.min(all.length, i + 6); for (; i < end; i++) replayOf(all[i]); if (i < all.length) idle(step); };
    idle(step); return () => { stop = true; };
  }, [all.length]);
  const roster: QueryPlayer[] = teamPlayers().map((p) => ({ id: p.id, first: p.first, last: p.last, num: String(p.num) }));
  const opps = [...new Set([...opponentsOf().map((o) => o.name), ...all.map((m) => m.opp)])];
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [miss, setMiss] = useState("");
  const [hit, setHit] = useState<{ q: ClipQuery; scope: Scope; chips: string[]; by?: "ai"; title: string } | null>(null);
  const [play, setPlay] = useState(false), [reelFor, setReelFor] = useState<string | null>(null), [open, setOpen] = useState<string | null>(null);
  const withVideo = all.filter((m) => m.video).length;
  const recentOpp = all.slice().sort((a, b) => (a.date < b.date ? 1 : -1))[0]?.opp;
  const examples = [roster[0] ? `${roster[0].first}'s kills this season` : "Kills this season", "Aces in the last 3 matches", recentOpp ? `Their kills vs ${recentOpp}` : "Their kills", "Shanked passes this month", "Blocks at 20+"];

  const run = async (s: string) => {
    setText(s); setPlay(false); setMiss(""); setOpen(null);
    const { scope, rest } = parseScope(s, opps, todayISO());
    const title = s.trim() ? s.trim()[0].toUpperCase() + s.trim().slice(1) : "Clips";
    const p = parseQuery(rest, roster);
    if (!p.empty) { setHit({ q: p.q, scope, chips: [...p.chips, ...scope.chips], title }); return; }
    if (!rest && scope.chips.length) { setHit({ q: { codes: null, players: [], opp: [], zones: [], sets: [], rots: [], pointsOnly: true }, scope, chips: ["Every point", ...scope.chips], title }); return; }
    if (!aiOn("clipSearch") || !aiAvailable()) { setHit(null); setMiss("Try naming a play (kills, aces, blocks, digs, passes, errors), a player, an opponent (“vs Buchanan”) or “last 3 matches”."); return; }
    setBusy(true);
    try { const x = await askJson<any>(aiQueryPrompt(rest, roster), { tier: "quick" }); const cq = cleanAiQuery(x, roster); setHit({ q: cq, scope, chips: [...describe(cq, roster), ...scope.chips], by: "ai", title }); }
    catch { setHit(null); setMiss("Couldn't work that out. Try naming a play, a player or an opponent."); }
    setBusy(false);
  };

  // a player's page sends a question here
  useEffect(() => { if (ui.filmAsk) { const q = ui.filmAsk; setUi({ filmAsk: "" }); run(q); } }, []);
  const scout = useMemo(() => {
    if (!hit || hit.scope.opps.length !== 1) return null;
    const ms = inScope(all, { ...hit.scope, last: null, since: null }).map((m) => replayOf(m)).filter(Boolean);
    return ms.length ? { opp: hit.scope.opps[0], n: ms.length, hitters: scoutHitters(ms.map((R) => R!.log)).filter((h) => h.kills + h.aces > 0).slice(0, 6) } : null;
  }, [hit]);
  const groups = useMemo(() => {
    if (!hit) return [];
    const ms = all.map((m) => { const R = replayOf(m); return R ? { m, R, id: m.id, date: m.date, opp: m.opp, log: R.log } : null; }).filter(Boolean) as any[];
    return searchSeason(ms, hit.q, hit.scope).map((g: any) => {
      const m = g.m.m, R = g.m.R, T = filmTiming(m, R, eventsOf(m.id));
      const clips: Clip[] = m.video ? clipsFrom(m, T, g.rows, () => true, label, m.film ? 5 : 8, 2) : [];
      return { m, T, rows: g.rows, clips };
    });
  }, [hit]);
  const total = groups.reduce((a, g) => a + g.rows.length, 0);
  // attacks: lead with the numbers, then how the same swings went by the ball before them
  const libMs = useMemo(() => all.map((m) => { const R = replayOf(m); return R ? { m, R, id: m.id, date: m.date, opp: m.opp, log: R.log } : null; }).filter(Boolean) as any[], [hit]);
  const line = hit && isAttackQuery(hit.q) ? attackLine(groups.flatMap((g) => g.rows)) : null;
  const splits = useMemo(() => {
    if (!hit || !isAttackQuery(hit.q)) return null;
    // one search for every swing that fits the rest of the question, then bucket by pass, set type and block
    const base: ClipQuery = { ...hit.q, codes: ["K", "KT", "AE", "AB", "TA"], ctx: undefined, at: undefined, bl: undefined, sh: undefined, row: undefined };
    const rows = searchSeason(libMs, base, hit.scope).flatMap((g) => g.rows) as any[];
    const keep = (l: any, skip: "ctx" | "at" | "bl" | "row") => (skip === "ctx" || !hit.q.ctx || hit.q.ctx.includes(l.cx)) && (skip === "at" || !hit.q.at || hit.q.at.includes(l.at)) && (skip === "bl" || !hit.q.bl || hit.q.bl.includes(l.bl)) && (!hit.q.sh || l.sh === hit.q.sh) && (skip === "row" || hit.q.row == null || l.fr === hit.q.row);
    const by = (skip: "ctx" | "at" | "bl" | "row", key: (l: any) => any) => { const m = new Map<any, any[]>(); for (const l of rows) if (keep(l, skip)) { const k = key(l); if (k == null) continue; m.set(k, [...(m.get(k) || []), l]); } return m; };
    const cx = by("ctx", (l) => l.cx), at = by("at", (l) => l.at), bl = by("bl", (l) => l.bl), fr = by("row", (l) => l.fr);
    const ctxRows = CTX_SPLITS.map(([lbl, ctx]) => ({ lbl, ctx, a: attackLine(ctx.flatMap((c) => cx.get(c) || [])) })).filter((r) => r.a);
    const ats = AT_SPLITS.map(([v, lbl]) => ({ v, lbl, a: attackLine(at.get(v) || []) })).filter((r) => r.a);
    const bls = BL_SPLITS.map(([v, lbl]) => ({ v, lbl, a: attackLine(bl.get(v) || []) })).filter((r) => r.a);
    const rws = ([[1, "Front row"], [0, "Back row"]] as [0 | 1, string][]).map(([v, lbl]) => ({ v, lbl, a: attackLine(fr.get(v) || []) })).filter((r) => r.a);
    const rowsSplit = rws.length > 1 || hit.q.row != null ? rws : [];
    return ctxRows.length > 1 || ats.length || bls.length || rowsSplit.length ? { base, rows: ctxRows.length > 1 ? ctxRows : [], ats, bls, rws: rowsSplit } : null;
  }, [hit, libMs]);
  const drillTag = (p: Partial<ClipQuery>, lbl: string) => { if (!hit) return; setPlay(false); setOpen(null); setHit({ ...hit, q: { ...hit.q, codes: ["K", "KT", "AE", "AB", "TA"], ...p }, chips: [...hit.chips.filter((c) => c !== lbl), lbl], title: `${hit.title} · ${lbl}` }); };
  const hit3 = (v: number) => (v < 0 ? "−" : "") + Math.abs(v).toFixed(3).replace(/^0/, "");
  const drill = (ctx: string[], lbl: string) => { if (!hit) return; const q = { ...hit.q, codes: ["K", "KT", "AE", "AB", "TA"], ctx }; setPlay(false); setOpen(null); setHit({ ...hit, q, chips: [...hit.chips.filter((c) => !/pass|system|transition|free ball|Attacks|Kills|errors/i.test(c)), "Attacks", lbl], title: `${hit.title.replace(/\s+(off|after|on|in|out of)\b.*$/i, "")} · ${lbl}` }); };
  const clips = groups.flatMap((g) => g.clips), playable = clips.filter((c) => resolve(c));
  const needFile = clips.length - playable.length, noVideo = groups.filter((g) => !g.m.video).reduce((a, g) => a + g.rows.length, 0);
  const onePlayer = hit && hit.q.players.length === 1 ? hit.q.players[0] : null;

  if (!all.some((m) => replayOf(m)?.log.length)) return null;
  return <Card title="Search all your film" className="fr-season">
    <p className="small muted">One question across every match{withVideo ? `, with ${plural(withVideo, "match", "matches")} of video` : ""}. Name plays, players, opponents and when.</p>
    <form className="fr-ask" onSubmit={(e) => { e.preventDefault(); if (text.trim()) run(text.trim()); }}>
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="“Maya's kills vs Buchanan”" aria-label="Search all your film" />
      <SayIt onHeard={(said) => { setText(said); run(said); }} />
      <button className="btn primary" disabled={busy || !text.trim()}>{busy ? "Thinking…" : "Search"}</button>
    </form>
    <div className="fr-examples">{examples.map((x) => <button key={x} className="fr-ex" onClick={() => run(x)}>{x}</button>)}</div>
    {miss && <p className="small muted">{miss}</p>}
    {hit && <div className="stack" style={{ marginTop: 10 }}>
      <div className="fr-understood"><span className="small muted">{hit.by === "ai" ? "Read as" : "Looking for"}</span>{hit.chips.map((c) => <span key={c} className="fr-chip">{c}</span>)}</div>
      {line && <p className="fr-line" aria-label="Hitting for these swings"><b>{hit3(line.hit)}</b> hitting · {line.K} kill{line.K === 1 ? "" : "s"}, {line.E} error{line.E === 1 ? "" : "s"} on {line.TA} swing{line.TA === 1 ? "" : "s"}</p>}
      <b>{total ? `${plural(total, "play")} in ${plural(groups.length, "match", "matches")}` : hit.scope.opps.length && !inScope(all, hit.scope).length ? `No matches against ${hit.scope.opps.join(" or ")} yet` : "No plays match"}</b>
      {total > 0 && <div className="row">
        {playable.length > 0 && <button className={"btn" + (play ? "" : " primary")} onClick={() => setPlay(!play)}>{play ? "Hide clips" : `Watch ${plural(playable.length, "clip")} back to back`}</button>}
        {onePlayer && playable.length > 0 && player(onePlayer) && <button className="btn" onClick={() => setReelFor(onePlayer)}>Make {player(onePlayer)!.first}'s highlight video</button>}
      </div>}
      {(needFile > 0 || noVideo > 0) && total > 0 && <p className="small muted">{[needFile ? `${plural(needFile, "clip")} need${needFile === 1 ? "s" : ""} the game video picked again (videos stay on the device they were chosen on)` : "", noVideo ? `${plural(noVideo, "play")} from matches with no video` : ""].filter(Boolean).join(". ")}.</p>}
      {play && <ClipPlayer key={hit.title} clips={playable} resolve={resolve} allowSave title={hit.title} fileName={(c) => `${hit.title}${c ? " " + c.label + " vs " + c.opp : ""}`.replace(/[^\w\- .#]+/g, "")} />}
      {reelFor && <ReelMaker id={reelFor} pool={playable} onClose={() => setReelFor(null)} />}
      {splits && splits.rows.length > 0 && <div className="fr-splits" role="group" aria-label="By the pass before the swing">
        <b className="small">By the ball before the swing</b>
        <table><thead><tr><th>Off</th><th className="num">K</th><th className="num">E</th><th className="num">Swings</th><th className="num">Hit</th><th /></tr></thead>
          <tbody>{splits.rows.map((r) => { const cur = !!hit.q.ctx && hit.q.ctx.length === r.ctx.length && r.ctx.every((c) => hit.q.ctx!.includes(c)); return <tr key={r.lbl} className={cur ? "on" : ""}><td>{r.lbl}</td><td className="num">{r.a!.K}</td><td className="num">{r.a!.E}</td><td className="num">{r.a!.TA}</td><td className="num"><b>{hit3(r.a!.hit)}</b></td>
            <td>{!cur && <button className="btn sm" onClick={() => drill(r.ctx, r.lbl)} aria-label={`Show swings ${r.lbl.toLowerCase()}`}>Show these</button>}</td></tr>; })}</tbody></table>
      </div>}
      {splits && splits.ats.length > 0 && <SplitTable label="By set type (tagged swings)" rows={splits.ats.map((r) => ({ key: r.v, lbl: r.lbl, a: r.a!, on: !!hit.q.at && hit.q.at.length === 1 && hit.q.at[0] === r.v, go: () => drillTag({ at: [r.v] }, r.lbl) }))} hit3={hit3} />}
      {splits && splits.rws.length > 0 && <SplitTable label="Front row vs back row" rows={splits.rws.map((r) => ({ key: String(r.v), lbl: r.lbl, a: r.a!, on: hit.q.row === r.v, go: () => drillTag({ row: r.v }, r.v ? "From the front row" : "From the back row") }))} hit3={hit3} />}
      {splits && splits.bls.length > 0 && <SplitTable label="Against the block (tagged swings)" rows={splits.bls.map((r) => ({ key: String(r.v), lbl: r.lbl, a: r.a!, on: !!hit.q.bl && hit.q.bl.length === 1 && hit.q.bl[0] === r.v, go: () => drillTag({ bl: [r.v] }, r.lbl) }))} hit3={hit3} />}
      {scout && scout.hitters.length > 0 && <div className="fr-scout">
        <b className="small">Their players against us ({plural(scout.n, "match", "matches")} vs {scout.opp})</b>
        <table><thead><tr><th>Player</th><th className="num">Kills</th><th className="num">Aces</th><th>Kills land</th><th /></tr></thead>
          <tbody>{scout.hitters.map((h) => <tr key={h.num}><td>#{h.num}</td><td className="num">{h.kills}</td><td className="num">{h.aces}</td><td className="small">{h.topZone ? `Mostly area ${h.topZone}` : h.kills ? "All over" : "–"}</td>
            <td>{h.kills > 0 && <button className="btn sm" onClick={() => run(`their kills from #${h.num} vs ${scout.opp}`)}>#{h.num}'s kills</button>}</td></tr>)}</tbody></table>
      </div>}
      <ul className="fr-groups">{groups.map((g) => { const on = open === g.m.id; return <li key={g.m.id}>
        <div className="fr-group-hd">
          <button className="fr-group-t" aria-expanded={on} onClick={() => setOpen(on ? null : g.m.id)}><b>vs {g.m.opp}</b><span className="small muted">{fmtDate(g.m.date)} · {plural(g.rows.length, "play")}{!g.m.video ? " · no video" : ""}</span></button>
          <button className="btn sm" onClick={() => go("film", g.m.id)}>Open in Film Room</button>
        </div>
        {on && <ul className="log film fr-rows">{g.rows.slice(0, 200).map((l: LogEntry) => { const s = l as any; return <li key={l.id}><span className="num fr-time">{g.m.video ? clock(Math.max(0, videoTime(g.T, l.id) - (g.m.film ? 5 : 8))) : "S" + l.set}</span><span>{label(l)}</span><span className={"small " + (s.w ? "pt-" + s.w : "muted")}>{s.w ? `${s.us}–${s.them}` : "S" + l.set}</span></li>; })}</ul>}
      </li>; })}</ul>
    </div>}
  </Card>;
}

function SplitTable({ label, rows, hit3 }: { label: string; rows: { key: string; lbl: string; a: { K: number; E: number; TA: number; hit: number }; on: boolean; go: () => void }[]; hit3: (v: number) => string }) {
  return <div className="fr-splits" role="group" aria-label={label}><b className="small">{label}</b>
    <table><thead><tr><th /><th className="num">K</th><th className="num">E</th><th className="num">Swings</th><th className="num">Hit</th><th /></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.key} className={r.on ? "on" : ""}><td>{r.lbl}</td><td className="num">{r.a.K}</td><td className="num">{r.a.E}</td><td className="num">{r.a.TA}</td><td className="num"><b>{hit3(r.a.hit)}</b></td>
        <td>{!r.on && <button className="btn sm" onClick={r.go} aria-label={`Show ${r.lbl.toLowerCase()} swings`}>Show these</button>}</td></tr>)}</tbody></table></div>;
}

/** Film Room home → Best of the season: the biggest rallies from every match with film, back to back. */
export function SeasonBest() {
  const [n, setN] = useState(15), [play, setPlay] = useState(false);
  const ms = matchesOf().filter((m) => m.kind === "match" && m.video && (m.rallies?.some((r) => typeof r.h === "number") || m.moments?.length));
  if (ms.length < 2) return null;
  const best = seasonBest(ms, n);
  const clips: Clip[] = best.map(({ m, r, i }) => ({ id: `${m.id}:best${i}`, matchId: m.id, url: m.video!, start: r.start, end: r.end, label: `vs ${m.opp}, ${m.rallies?.length ? "rally" : "moment"} ${i + 1}`, t: "RALLY", date: m.date, opp: m.opp }));
  const playable = clips.filter((c) => resolve(c)), away = clips.length - playable.length;
  return <Card title="Best of the season" className="fr-season-best">
    <p className="small muted">The biggest rallies from {plural(ms.length, "match", "matches")} of film, by the crowd's reaction and how long the ball stayed up. At most four from any one match.</p>
    <div className="row">
      <label className="row small" style={{ gap: 6 }}>Top <select className="input" style={{ width: "auto" }} value={n} onChange={(e) => { setN(+e.target.value); setPlay(false); }} aria-label="How many rallies">{[10, 15, 20, 30].map((x) => <option key={x} value={x}>{x}</option>)}</select></label>
      {playable.length > 0 && <button className={"btn" + (play ? "" : " primary")} onClick={() => setPlay(!play)}>{play ? "Hide" : `Watch the season's best ${playable.length}`}</button>}
    </div>
    {away > 0 && <p className="small muted">{plural(away, "rally", "rallies")} need{away === 1 ? "s" : ""} the game video picked again (videos stay on the device they were chosen on).</p>}
    {play && <ClipPlayer key={n} clips={playable} resolve={resolve} allowSave title="Best of the season" fileName={(c) => `Best of the season${c ? " " + c.label : ""}`.replace(/[^\w\- .#]+/g, "")} />}
  </Card>;
}

/** Ask out loud (Safari on iPhone and iPad, Chrome): one phrase, then it searches. Hidden where the browser can't listen. */
function SayIt({ onHeard }: { onHeard: (said: string) => void }) {
  const SR: any = typeof window !== "undefined" ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;
  const [on, setOn] = useState(false), [msg, setMsg] = useState(""), rec = useRef<any>(null);
  useEffect(() => () => { try { rec.current?.stop(); } catch { /* ignore */ } }, []);
  if (!SR) return null;
  const go = () => {
    if (on) { rec.current?.stop(); return; }
    const r = new SR(); r.lang = "en-US"; r.continuous = false; r.interimResults = false; rec.current = r;
    r.onresult = (e: any) => { const said = String(e.results?.[0]?.[0]?.transcript || "").trim(); if (said) { setMsg(""); onHeard(said); } };
    r.onerror = (e: any) => setMsg(e?.error === "not-allowed" ? "Microphone access is off for FloorCall. Allow it in the browser's site settings." : e?.error === "no-speech" ? "Didn't hear anything. Tap and try again." : "Voice stopped.");
    r.onend = () => setOn(false);
    try { r.start(); setOn(true); setMsg(""); } catch { setMsg("Couldn't start the microphone."); }
  };
  return <>
    <button type="button" className={"btn" + (on ? " primary" : "")} aria-pressed={on} onClick={go} aria-label={on ? "Stop listening" : "Ask out loud"}>{on ? "Listening…" : "🎤"}</button>
    {msg && <span className="small muted fr-say" role="status">{msg}</span>}
  </>;
}
