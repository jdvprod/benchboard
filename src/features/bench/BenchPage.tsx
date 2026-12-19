/** Bench: the screen for coaches' iPads and phones while one person stats the match on Track. Read-only (nothing here
 *  changes a stat), big type, and each coach picks the cards they want on this device. Updates every few seconds:
 *  the stat keeper's taps reach the team in the cloud, or straight over Link phones when the gym has no internet. */
import { useEffect, useState } from "react";
import { currentMatch, eventsOf, get, matchesOf, opponentsOf, oppKey, playerName, replayOf, setPrefs, state, team, useVersion } from "../../data/store";
import { aggregate, runOf, serverOf } from "../../sports/volleyball/engine";
import { fmtAvg, fmtHit, fmtPct, hitting, passAvg, ratio, serveErrors, serveInPct, teamMetrics } from "../../sports/volleyball/metrics";
import { benchAlerts, BENCH_CARDS, BENCH_DEFAULT, lastTime } from "../../sports/volleyball/bench";
import { scoutKeys } from "../../import/dvwScout";
import { scoutLine, scoutTotals } from "../../film/scout";
import { isLinked, pullTeam, status } from "../../cloud/sync";
import { sideNames } from "../../app/Scoreboard";
import { logText } from "../track/Tracker";
import { linksNow } from "../../cloud/peer";

const ago = (ms: number) => { const s = Math.round((Date.now() - ms) / 1000); return s < 5 ? "just now" : s < 60 ? `${s} s ago` : `${Math.round(s / 60)} min ago`; };

export function BenchPage() {
  useVersion();
  const t = team()!, cur = currentMatch();
  const [, tick] = useState(0);
  const linked = isLinked(t.id), peers = linksNow().filter((l) => l.state === "open").length;
  // faster than the usual sync while a coach is watching the bench screen
  useEffect(() => {
    const iv = setInterval(() => { if (linked && document.visibilityState === "visible") pullTeam(t.id).catch(() => {}); tick((n) => n + 1); }, 3000);
    return () => clearInterval(iv);
  }, [linked, t.id]);
  const games = matchesOf().filter((m) => m.kind === "match");
  const [pick, setPick] = useState("");
  const m = (pick && get("matches", pick)) || (cur && cur.kind === "match" ? cur : null) || games.find((g) => g.status === "live") || games[0];
  const prefs = state.prefs.bench || { cards: BENCH_DEFAULT, scope: "set" as const };
  const setB = (p: Partial<typeof prefs>) => setPrefs({ bench: { ...prefs, ...p } });
  const [edit, setEdit] = useState(false);

  if (!m) return <div className="page bench"><section className="card"><h2>Bench</h2><p>Nothing to follow yet. When someone starts tracking a match on the Track tab, its live stats show up here for every coach on the team.</p></section></div>;
  const R = replayOf(m)!, c = R.cur, names = sideNames(m, t.name), live = m.status === "live" && !R.matchOver;
  const evs = eventsOf(m.id), lastTs = evs.length ? evs[evs.length - 1].ts : null;
  // a live match with no new play for three minutes: maybe a long timeout, maybe the keeper's phone lost the internet
  const quiet = live && linked && lastTs != null && Date.now() - lastTs > 180_000;
  const setOnly = prefs.scope === "set" && !!c;
  const A = aggregate(setOnly ? [c!] : R.sets), M = teamMetrics(A);
  const name = (id: string) => playerName(id);
  const run = runOf(c), srv = c ? serverOf(c) : null;
  const alerts = benchAlerts(A, name, { R: live ? R : null, them: names.them, setOnly });
  const players = Object.entries(A.ps);
  // between sets: the set that just ended, until the next one is a few rallies in
  const done = R.sets.filter((x) => x.over), prev = done[done.length - 1];
  const between = !!prev && !R.matchOver && (!c || c === prev || c.rallies.length < 3);
  const recap = between ? (() => { const P = aggregate([prev]), PM = teamMetrics(P); return { P, PM, alerts: benchAlerts(P, name, { setOnly: true }).slice(0, 3) }; })() : null;
  const show = (k: string) => prefs.cards.includes(k);
  const key = (x: string) => x.trim().toLowerCase();
  const last = show("history") ? lastTime(games
    .filter((g) => g.id !== m.id && g.status === "done" && key(g.opp) === key(m.opp) && g.date <= m.date)
    .sort((a, b) => b.date.localeCompare(a.date))
    .flatMap((g) => { const r = replayOf(g); return r && r.sets.length ? [{ date: g.date, us: r.wonUs, them: r.wonThem, A: aggregate(r.sets) }] : []; })) : null;
  const opp = opponentsOf().find((o) => oppKey(o.name) === oppKey(m.opp));
  const dvKeys = opp?.dv?.[0] ? scoutKeys(opp.dv[0]).slice(0, 3) : [];
  const filmTop = opp ? scoutTotals((opp.films || []).filter((f) => f.evs.length)).filter((x) => x.K + x.SA + x.B > 0).slice(0, 3) : [];
  const longDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const toggle = (k: string) => setB({ cards: show(k) ? prefs.cards.filter((x) => x !== k) : BENCH_CARDS.map(([x]) => x).filter((x) => x === k || prefs.cards.includes(x)) });

  return <div className="page bench">
    <section className="bn-now" aria-label="Score">
      <div className="bn-score"><span className="bn-team">{names.us}</span><b className="bn-pts">{c?.us ?? 0}</b><span className="bn-dash">–</span><b className="bn-pts them">{c?.them ?? 0}</b><span className="bn-team">{names.them}</span></div>
      <div className="bn-facts">
        <span>{R.matchOver ? "Final" : c?.over ? `Set ${c.n} final` : `Set ${c?.n ?? 1}`} · sets {R.wonUs}–{R.wonThem}</span>
        {c && live && !c.over && <span>Rotation {c.rot}{srv ? ` · ${c.serve === "us" ? name(srv) + " serving" : names.them + " serving"}` : ""}</span>}
        {c && <span>Timeouts left {Math.max(0, 2 - c.to.us)} · subs {c.subs}</span>}
        {run.n >= 2 && !c?.over && <span className={run.side === "us" ? "bn-up" : "bn-down"}>{run.side === "us" ? names.us : names.them} on a {run.n}–0 run</span>}
      </div>
      <div className="bn-meta">
        <span className={"bn-live" + (live ? " on" : "")}>{live ? "Live" : m.status === "live" ? "Paused" : "Not live"}</span>
        <span>{lastTs ? `Last play ${ago(Math.min(lastTs, Date.now()))}` : "No plays yet"}{linked ? ` · checked ${ago(status.last || Date.now())}` : peers ? ` · linked to ${peers} phone${peers > 1 ? "s" : ""}` : " · this device only"}</span>
        <div className="seg-mini" role="group" aria-label="Stats for">
          <button aria-pressed={setOnly} onClick={() => setB({ scope: "set" })}>This set</button>
          <button aria-pressed={!setOnly} onClick={() => setB({ scope: "match" })}>Match</button>
        </div>
        <button className="btn sm ghost" aria-expanded={edit} onClick={() => setEdit(!edit)}>Choose cards</button>
      </div>
      {quiet && <p className="bn-quiet" role="status">No new plays for {Math.round((Date.now() - lastTs!) / 60000)} minutes. If the match is still going, check that the stat keeper's phone is online (or link phones from the Track tab).</p>}
      {edit && <fieldset className="bn-pick"><legend>Show on this device</legend>{BENCH_CARDS.map(([k, l]) => <label key={k}><input type="checkbox" checked={show(k)} onChange={() => toggle(k)} /> {l}</label>)}</fieldset>}
      {!linked && !peers && <p className="bn-note">Only this device's stats show here. To follow another device's tracking, share the team with your coaches (Team tab → Invite a coach), or link phones from the Track tab when there's no internet.</p>}
      {games.length > 1 && <label className="bn-match"><span>Match</span><select className="input" value={m.id} onChange={(e) => setPick(e.target.value)}>{games.map((g) => <option key={g.id} value={g.id}>{g.opp} · {g.date}{g.status === "live" ? " (live)" : ""}</option>)}</select></label>}
    </section>

    {recap && <section className="card bn-recap" aria-label={`Set ${prev.n} recap`}>
      <h2>Set {prev.n}: {prev.us > prev.them ? "won" : "lost"} {prev.us}–{prev.them}</h2>
      <div className="bn-kpis">
        <div><b>{fmtPct(recap.PM.sideOut)}</b><span>side-out</span></div>
        <div><b>{fmtAvg(recap.PM.passAvg)}</b><span>pass avg</span></div>
        <div><b>{fmtHit(recap.PM.hitting)}</b><span>hitting</span></div>
        <div><b>{serveErrors(recap.P.T)}</b><span>missed serves</span></div>
      </div>
      {recap.alerts.length ? <><h3>Talk about</h3><ul>{recap.alerts.map((a) => <li key={a.key} className={"bn-" + a.tone}>{a.text}</li>)}</ul></> : <p className="bn-empty">No big problems in that set.</p>}
    </section>}

    <div className="bn-grid">
      {show("alerts") && <section className="card bn-card bn-alerts" aria-label="Needs attention"><h2>Needs attention</h2>
        {alerts.length ? <ul>{alerts.map((a) => <li key={a.key} className={"bn-" + a.tone + (a.urgent ? " urgent" : "")}>{a.text}</li>)}</ul> : <p className="bn-empty">Nothing stands out yet.</p>}
      </section>}

      {show("history") && <section className="card bn-card" aria-label="Last time vs them"><h2>Last time vs {m.opp}</h2>
        {last ? <>
          <p className="bn-last"><b>{last.us > last.them ? "Won" : last.us < last.them ? "Lost" : "Split"} {last.us}–{last.them}</b> on {longDate(last.date)}{last.meetings > 1 ? ` · played them ${last.meetings} times` : ""}</p>
          {last.hitters.length > 0 && <ul className="bn-list">{last.hitters.map((h) => <li key={h.who}><b>{h.who}</b>: {h.K} kill{h.K === 1 ? "" : "s"}{h.zone ? `, mostly to zone ${h.zone}` : ""}</li>)}</ul>}
          {last.weakRot && <p className="bn-last">Our toughest rotation then: {last.weakRot.r} (sided out {last.weakRot.rw} of {last.weakRot.rn}).</p>}
          {!last.hitters.length && !last.weakRot && <p className="bn-empty">No hitter or rotation detail from that match.</p>}
        </> : <p className="bn-empty">First time playing them this season.</p>}
        {filmTop.length > 0 && <><h3 className="bn-sub">From their film</h3><ul className="bn-list">{filmTop.map((x) => <li key={x.n}><b>#{x.n}</b>: {scoutLine(x)}</li>)}</ul></>}
        {dvKeys.length > 0 && <><h3 className="bn-sub">From their DataVolley file</h3><ul className="bn-list">{dvKeys.map((k) => <li key={k}>{k}</li>)}</ul></>}
      </section>}

      {show("hitting") && <section className="card bn-card" aria-label="Hitting"><h2>Hitting {M.hitting != null && <small>{fmtHit(M.hitting)} team</small>}</h2>
        <table className="bn-t"><thead><tr><th scope="col">Player</th><th scope="col">K</th><th scope="col">E</th><th scope="col">TA</th><th scope="col">Hit</th></tr></thead>
          <tbody>{players.filter(([, s]) => s.TA > 0).sort((a, b) => b[1].K - a[1].K || b[1].TA - a[1].TA).map(([id, s]) => <tr key={id}><th scope="row">{name(id)}</th><td>{s.K}</td><td>{s.AE}</td><td>{s.TA}</td><td className={(hitting(s) ?? 0) >= 0.3 ? "bn-up" : (hitting(s) ?? 0) < 0.1 ? "bn-down" : ""}>{fmtHit(hitting(s))}</td></tr>)}</tbody></table>
        {!players.some(([, s]) => s.TA > 0) && <p className="bn-empty">No swings yet.</p>}
      </section>}

      {show("passing") && <section className="card bn-card" aria-label="Serve receive"><h2>Serve receive {M.passAvg != null && <small>{fmtAvg(M.passAvg)} avg · side-out {fmtPct(M.sideOut)}</small>}</h2>
        <table className="bn-t"><thead><tr><th scope="col">Passer</th><th scope="col">Avg</th><th scope="col">Passes</th><th scope="col">3s</th><th scope="col">Aced</th></tr></thead>
          <tbody>{players.filter(([, s]) => s.R > 0).sort((a, b) => b[1].R - a[1].R).map(([id, s]) => <tr key={id}><th scope="row">{name(id)}</th><td className={(passAvg(s) ?? 0) >= 2.2 ? "bn-up" : (passAvg(s) ?? 3) < 1.6 ? "bn-down" : ""}>{fmtAvg(passAvg(s), 1)}</td><td>{s.R}</td><td>{s.R3}</td><td>{s.P0}</td></tr>)}</tbody></table>
        {!players.some(([, s]) => s.R > 0) && <p className="bn-empty">No passes yet.</p>}
      </section>}

      {show("serving") && <section className="card bn-card" aria-label="Serving"><h2>Serving {M.serveIn != null && <small>{fmtPct(M.serveIn)} in · point-scoring {fmtPct(M.pointScoring)}</small>}</h2>
        <table className="bn-t"><thead><tr><th scope="col">Server</th><th scope="col">Aces</th><th scope="col">Errors</th><th scope="col">In</th><th scope="col">Points</th></tr></thead>
          <tbody>{Object.entries(A.srv).sort((a, b) => b[1].n - a[1].n).map(([id, v]) => { const s = A.ps[id]; return <tr key={id}><th scope="row">{name(id)}</th><td>{s?.SA ?? 0}</td><td>{s ? serveErrors(s) : 0}</td><td>{fmtPct(s ? serveInPct(s, v.n) : null)}</td><td>{v.w}/{v.n}</td></tr>; })}</tbody></table>
        {!Object.keys(A.srv).length && <p className="bn-empty">No serves yet.</p>}
      </section>}

      {show("rotations") && <section className="card bn-card" aria-label="Rotations"><h2>Rotations <small>side-out and point-scoring</small></h2>
        <table className="bn-t"><thead><tr><th scope="col">Rot</th><th scope="col">Side-out</th><th scope="col">Serving</th><th scope="col">+/−</th></tr></thead>
          <tbody>{[1, 2, 3, 4, 5, 6].map((r) => { const x = A.rot[r], so = ratio(x.rw, x.rn); return <tr key={r} className={c && live && c.rot === r ? "bn-here" : ""}><th scope="row">{r}{c && live && c.rot === r ? " ●" : ""}</th><td className={so != null && x.rn >= 3 ? (so >= 0.6 ? "bn-up" : so < 0.4 ? "bn-down" : "") : ""}>{x.rn ? `${x.rw}/${x.rn}` : "—"}</td><td>{x.sn ? `${x.sw}/${x.sn}` : "—"}</td><td>{x.w - x.l > 0 ? "+" : ""}{x.w - x.l}</td></tr>; })}</tbody></table>
      </section>}

      {show("them") && <section className="card bn-card" aria-label="Their hitters"><h2>Their hitters</h2>
        {Object.keys(A.opp).length ? <table className="bn-t"><thead><tr><th scope="col">Player</th><th scope="col">K</th><th scope="col">E</th><th scope="col">Aces</th><th scope="col">Goes to</th></tr></thead>
          <tbody>{Object.entries(A.opp).sort((a, b) => b[1].K - a[1].K).slice(0, 8).map(([o, x]) => { const z = Object.entries(x.z).sort((a, b) => b[1] - a[1])[0]; return <tr key={o}><th scope="row">{/^\d+$/.test(o) ? "#" + o : o}</th><td>{x.K}</td><td>{x.E}</td><td>{x.A}</td><td>{z ? `zone ${z[0]}` : "—"}</td></tr>; })}</tbody></table>
          : <p className="bn-empty">Shows when the stat keeper adds their jersey numbers to kills and aces.</p>}
      </section>}

      {show("plays") && <section className="card bn-card" aria-label="Last plays"><h2>Last plays</h2>
        <ol className="bn-plays">{R.log.filter((l) => l.kind === "stat" || l.kind === "sub" || l.kind === "to").slice(-10).reverse().map((l) => <li key={l.id}>{logText(l, m, t.name)}</li>)}</ol>
      </section>}
    </div>
  </div>;
}
