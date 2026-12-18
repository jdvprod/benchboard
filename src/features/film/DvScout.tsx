/** Film Room → Scout from a DataVolley file: a .dvw of the opponent's match (from VolleyMetrics, a film exchange or
 *  another coach) becomes a scouting report: their hitters off good and bad passes, by set call and against the block,
 *  where the ball goes, the setter in and out of system, servers and passers. Saved on the opponent; Matchup shows it. */
import { useState } from "react";
import { ensureOpponent, get, opponentsOf, patch, toast, uid, useVersion } from "../../data/store";
import type { Opponent } from "../../data/model";
import { Card, fmtDate } from "../../ui/kit";
import { parseDvw, Dvw } from "../../import/dvw";
import { comboName, hitOf, Line, Pass, PASS_LABEL, ScoutReport, scoutKeys, scoutReport } from "../../import/dvwScout";
import { zoneSpot } from "../../import/dvw";
import { CourtSvg } from "../../ui/court";
import { zoneOf } from "../../sports/volleyball/engine";

const hit = (l?: Line) => { const v = l ? hitOf(l) : null; return v == null ? "–" : (v < 0 ? "−" : "") + Math.abs(v).toFixed(3).replace(/^0/, ""); };
const top = (o: Record<string | number, number>) => Object.entries(o).sort((a, b) => b[1] - a[1])[0];
const share = (o: Record<string, number>) => { const n = Object.values(o).reduce((a, b) => a + b, 0); return Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${comboName(k)} ${Math.round((v / n) * 100)}%`).join(" · "); };

async function readDvw(f: File): Promise<Dvw> {
  const buf = await f.arrayBuffer(); let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { text = new TextDecoder("windows-1252").decode(buf); }
  return parseDvw(text);
}

export function DvScoutStart() {
  useVersion();
  const opps = opponentsOf();
  const [d, setD] = useState<{ d: Dvw; file: string } | null>(null);
  const [opened, setOpened] = useState<{ o: Opponent; id: string } | null>(null);
  const known = (n: string) => opps.some((o) => o.name.trim().toLowerCase() === n.trim().toLowerCase());
  const save = (side: "home" | "vis") => {
    if (!d) return;
    const r = scoutReport(d.d, side), o = ensureOpponent(r.team), id = uid("dv");
    const list = [{ ...r, id, at: Date.now(), file: d.file }, ...(get("opponents", o.id)?.dv || [])].slice(0, 8);
    patch("opponents", o.id, { dv: list }); setD(null); setOpened({ o: get("opponents", o.id)!, id });
    toast(`Scouting report on ${r.team} saved. It's on their Matchup page too.`);
  };
  const recent = opps.flatMap((o) => (o.dv || []).map((r) => ({ o, r }))).sort((a, b) => b.r.at - a.r.at).slice(0, 6);
  const show = opened ? (get("opponents", opened.o.id)?.dv || []).find((r) => r.id === opened.id) : null;
  return <Card title="Scout from a DataVolley file" className="dv-start">
    <div className="stack">
      <p className="small muted">Got a .dvw of their match from VolleyMetrics, a film exchange or another coach? It becomes a scouting report: each hitter off good and bad passes, by set (pipe, slide, quick) and against the block, where they hit, where their setter goes in and out of system, and their servers and passers.</p>
      <label className="btn sm primary" style={{ cursor: "pointer", alignSelf: "start" }}>Choose a .dvw file<input type="file" accept=".dvw,.vsm,text/plain" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { setD({ d: await readDvw(f), file: f.name }); setOpened(null); } catch (err: any) { toast(`${f.name}: ${err?.message || "couldn't read this DataVolley file."}`); } }} aria-label="DataVolley file of their match" /></label>
      {d && <div className="dv-pick" role="group" aria-label="Which team are you scouting?">
        <b>{d.d.teams.home} vs {d.d.teams.vis}{d.d.date ? ` · ${fmtDate(d.d.date)}` : ""}</b>
        <span className="small muted">Which team are you scouting?</span>
        <div className="row">{(["home", "vis"] as const).map((s) => { const n = d.d.teams[s]; return <button key={s} className={"btn" + (known(n) ? " primary" : "")} onClick={() => save(s)}>Scout {n}</button>; })}</div>
      </div>}
      {show && <DvReport r={show} />}
      {!d && !show && recent.length > 0 && <ul className="dv-recent">{recent.map(({ o, r }) => <li key={r.id}><button className="btn sm ghost" onClick={() => setOpened({ o, id: r.id })}>{r.team} vs {r.vs}{r.date ? ` · ${fmtDate(r.date)}` : ""}</button></li>)}</ul>}
    </div>
  </Card>;
}

/** DataVolley's 1–9 landing zones on our side of the net, as app zones and spots for a heat map. */
function courtOf(to: Record<number, number>) {
  const byZone: Record<string, number> = {}, spots: [number, number][] = []; let total = 0;
  for (const [z, n] of Object.entries(to)) { const p = zoneSpot(+z, "us"); if (!p) continue; const k = String(zoneOf(p[0], p[1])); byZone[k] = (byZone[k] || 0) + n; total += n; for (let i = 0; i < n; i++) spots.push([p[0] + ((i * 37) % 10) / 10 - 0.45, p[1] + ((i * 53) % 10) / 10 - 0.45]); }
  return { half: "us" as const, byZone, total, heat: true, spots };
}

/** The report itself (Film Room and the opponent's Matchup page). */
export function DvReport({ r }: { r: ScoutReport }) {
  const [open, setOpen] = useState<string | null>(null);
  const keys = scoutKeys(r);
  const passes: Pass[] = ["good", "ok", "bad", "none"];
  const hitters = r.hitters.filter((h) => h.all.TA >= 2);
  return <section className="dv-report" aria-label={`Scouting report: ${r.team}`}>
    <h3>{r.team} vs {r.vs}{r.date ? ` · ${fmtDate(r.date)}` : ""} <small>{r.sets ? `sets ${r.sets} · ` : ""}{r.rallies} rallies</small></h3>
    {keys.length > 0 && <ul className="dv-keys">{keys.map((k) => <li key={k}>{k}</li>)}</ul>}
    <h4>Hitters</h4>
    <div className="dv-scroll"><table className="dv-t">
      <thead><tr><th>Player</th><th className="num">K</th><th className="num">E</th><th className="num">TA</th><th className="num">Hit</th><th className="num" title={PASS_LABEL.good}>Good pass</th><th className="num" title={PASS_LABEL.bad}>Bad pass</th><th>Hits to</th><th /></tr></thead>
      <tbody>{hitters.map((h) => { const z = top(h.to), on = open === h.num; return [
        <tr key={h.num}><td>#{h.num} {h.name}</td><td className="num">{h.all.K}</td><td className="num">{h.all.E}</td><td className="num">{h.all.TA}</td><td className="num"><b>{hit(h.all)}</b></td>
          <td className="num">{h.byPass.good.TA ? `${hit(h.byPass.good)} (${h.byPass.good.TA})` : "–"}</td><td className="num">{h.byPass.bad.TA ? `${hit(h.byPass.bad)} (${h.byPass.bad.TA})` : "–"}</td>
          <td>{z ? `zone ${z[0]}` : "–"}</td><td><button className="btn sm ghost" aria-expanded={on} onClick={() => setOpen(on ? null : h.num)} aria-label={`More on #${h.num}`}>{on ? "Less" : "More"}</button></td></tr>,
        ]; })}</tbody>
    </table></div>
    {(() => { const h = hitters.find((x) => x.num === open); return h && <div className="dv-more" role="region" aria-label={`More on #${h.num}`}><b>#{h.num} {h.name}</b>

          <div className="dv-split"><b>By the pass</b>{passes.filter((p) => h.byPass[p].TA).map((p) => <span key={p}>{PASS_LABEL[p]}: {hit(h.byPass[p])} ({h.byPass[p].K}–{h.byPass[p].E}–{h.byPass[p].TA})</span>)}</div>
          {r.hasCombos && Object.keys(h.byCombo).length > 0 && <div className="dv-split"><b>By set</b>{Object.entries(h.byCombo).sort((a, b) => b[1].TA - a[1].TA).map(([c, l]) => <span key={c}>{comboName(c)}: {hit(l)} ({l.K}–{l.E}–{l.TA})</span>)}</div>}
          {r.hasBlockers && Object.keys(h.byBlock).length > 0 && <div className="dv-split"><b>Against the block</b>{Object.entries(h.byBlock).sort().map(([b, l]) => <span key={b}>{b === "0" ? "No block" : `${b} blocker${b === "1" ? "" : "s"}`}: {hit(l)} ({l.TA})</span>)}</div>}
          <div className="dv-split"><b>Where the ball goes</b>{Object.entries(h.to).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([zz, n]) => <span key={zz}>zone {zz}: {n}</span>)}</div>
        </div>; })()}
    {(() => { const h = hitters.find((x) => x.num === open), atk: Record<number, number> = {}, srv: Record<number, number> = {};
      for (const x of h ? [h] : r.hitters) for (const [z, n] of Object.entries(x.to)) atk[+z] = (atk[+z] || 0) + n;
      for (const s2 of r.servers) for (const [z, n] of Object.entries(s2.to)) srv[+z] = (srv[+z] || 0) + n;
      const a = courtOf(atk), sv = courtOf(srv);
      return (a.total > 0 || sv.total > 0) && <div className="dv-courts">
        {a.total > 0 && <figure><CourtSvg half="us" counts={a} label={`Where ${h ? "#" + h.num + "'s" : "their"} attacks land on our side`} className="courtsvg dv-court" /><figcaption>Where {h ? `#${h.num}'s` : "their"} attacks go ({a.total})</figcaption></figure>}
        {sv.total > 0 && <figure><CourtSvg half="us" counts={sv} label="Where their serves land on our side" className="courtsvg dv-court" /><figcaption>Where their serves go ({sv.total})</figcaption></figure>}
      </div>; })()}
    {(Object.keys(r.setter.in).length > 0 || Object.keys(r.setter.out).length > 0) && <><h4>Their setter off serve receive</h4>
      <p className="dv-p">{Object.keys(r.setter.in).length > 0 && <span><b>Good pass:</b> {share(r.setter.in)}</span>}{Object.keys(r.setter.out).length > 0 && <span><b>Not a good pass:</b> {share(r.setter.out)}</span>}</p></>}
    <div className="dv-two">
      {r.servers.length > 0 && <div><h4>Servers</h4><table className="dv-t"><thead><tr><th>Player</th><th className="num">Serves</th><th className="num">Aces</th><th className="num">Errors</th><th>Aims at</th></tr></thead>
        <tbody>{r.servers.map((s) => { const z = top(s.to); return <tr key={s.num}><td>#{s.num} {s.name}</td><td className="num">{s.n}</td><td className="num">{s.aces}</td><td className="num">{s.errors}</td><td>{z ? `zone ${z[0]}` : "–"}</td></tr>; })}</tbody></table></div>}
      {r.passers.length > 0 && <div><h4>Passers</h4><table className="dv-t"><thead><tr><th>Player</th><th className="num">Passes</th><th className="num">Avg (0–3)</th><th className="num">Aced</th></tr></thead>
        <tbody>{r.passers.map((p) => <tr key={p.num}><td>#{p.num} {p.name}</td><td className="num">{p.n}</td><td className="num">{(p.pts / p.n).toFixed(1)}</td><td className="num">{p.errors}</td></tr>)}</tbody></table></div>}
    </div>
  </section>;
}
