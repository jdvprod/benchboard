/** FloorCall Recruit: player profiles and team recruiting boards for college coaches. Separate from the coaching app.
 *   #/p/CODE  a player's profile     #/b/CODE  a team's recruiting board     #/college  search for approved college staff
 *   #/guide  #/emails  #/studio  for athletes: recruiting guide, emails to coaches, Reel Studio
 *   #/  what this is, enter a code */
import { AccountButton } from "../cloud/AccountPanel";
import { physOf } from "./physical";
import { contactUrl } from "../cloud/links";
import { CodeBox } from "../cloud/CodeBox";
import "../styles/app.css";
import "./recruit.css";
import "../ui/sitebar.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { watchErrors } from "../app/errors";
import { cloudAvailable, consumeAuthRedirect, currentUser, rpc, TOO_MANY, tooMany } from "../cloud/client";
import { ClipPlayer } from "../ui/ClipPlayer";
import { Clip, videoKind } from "../film/clips";
import { fmtAvg, fmtHit, fmtNum, fmtPct } from "../sports/volleyball/metrics";
import type { RecruitData } from "../features/player/recruitData";
import { College } from "./College";
import { COLLEGE_SEARCH } from "./flags";
import { EligibilityPage, EmailsPage, GuidePage, SchoolsPage, StudioPage } from "./Guide";
import { SiteSwitch } from "../ui/SiteSwitch";
import { SiteGate } from "../cloud/SiteGate";

const parse = () => location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean);
function useRoute() { const [r, setR] = useState(parse()); useEffect(() => { const f = () => { setR(parse()); scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []); return r; }
const day = (d: string | number) => { const x = typeof d === "number" ? new Date(d) : new Date(d + "T12:00:00"); return isNaN(+x) ? String(d) : x.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); };
const safeUrl = (u?: string) => { const v = (u || "").trim(); if (!v) return ""; try { const x = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : "https://" + v); return x.protocol === "https:" || x.protocol === "http:" ? x.href : ""; } catch { return ""; } };
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const mail = (e?: string) => (e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()) ? "mailto:" + e.trim() : "");

function Shell({ children, crumb }: { children: any; crumb?: string }) {
  return <div className="rc">
    <header className="rc-top"><a className="rc-brand" href="#/"><img className="brandmark" src="../brand/mark-black.png" alt="" width="26" height="26" /><b>FloorCall</b><span>Recruit</span></a>{crumb && <span className="rc-crumb">{crumb}</span>}<SiteSwitch here="recruit" /><AccountButton from="recruit" /></header>
    <main className="rc-main">{children}</main>
    <footer className="rc-foot">Profiles are shared by the player's coach with the family's permission. Stats are recorded live by the team's coaching staff with FloorCall. · <a href="../legal/privacy.html">Privacy</a> · <a href="../legal/terms.html">Terms</a> · <a href={contactUrl("recruit")}>Help</a></footer>
  </div>;
}

function useRpc<T>(fn: string, code: string, ok: (r: T) => boolean, missing: string) {
  const [d, setD] = useState<T | null>(null), [err, setErr] = useState("");
  useEffect(() => {
    if (!cloudAvailable()) { setErr("This site isn't connected yet."); return; }
    rpc(fn, { share: code }, true).then((r: any) => (r && ok(r) ? setD(r) : setErr(missing))).catch((e) => setErr(tooMany(e) ? TOO_MANY : "Couldn't load it. Check your connection."));
  }, [code]);
  return { d, err };
}

const ord = (n: number) => n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th");

/* ---------- a player's profile ---------- */
function Profile({ code }: { code: string }) {
  const { d, err } = useRpc<{ html: string; data: RecruitData | null; updated_at: string }>("recruit_view", code, (r) => !!(r.html || r.data), "This profile isn't shared right now. Ask the player's coach for a current link.");
  useEffect(() => { if (d?.data) document.title = `${d.data.player.first} ${d.data.player.last} · Class of ${d.data.player.grad || "—"} · FloorCall Recruit`; }, [d]);
  // count the visit once per browser session, so the family and coach know when colleges look
  useEffect(() => { if (!d) return; const k = "rc-seen-" + code; try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1"); } catch { /* private window */ } rpc("recruit_seen", { share: code }, true).catch(() => {}); }, [!!d, code]);
  if (!d) return <Shell><p className="rc-empty">{err || "Loading the profile…"}</p></Shell>;
  if (!d.data) return <Shell><iframe className="recruit-frame" title="Recruiting profile" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={d.html.replace("<head>", '<head><base target="_blank">')} /></Shell>;
  const { player: p, team: t, profile: pr, season: s, games, clips } = d.data;
  const video = safeUrl(pr.video), vk = video ? videoKind(video) : "other";
  const fullVideo: Clip[] = video && (vk === "youtube" || vk === "vimeo") ? [{ id: "full", matchId: "", url: video, start: 0, end: 36000, label: "Highlight video", t: "VID", date: "", opp: "" }] : [];
  // only what the staff recorded: a team that doesn't track digs shouldn't make a player look like she has none
  const tiles: [string, string, string, number][] = [
    ["Kills / set", fmtNum(s.kps, 2), `${plural(s.K, "kill")}`, s.K + s.TA], ["Hitting %", s.TA ? fmtHit(s.hitting) : "—", `${plural(s.TA, "swing")}, ${plural(s.AE, "error")}`, s.TA], ["Aces / set", fmtNum(s.acesPs, 2), `${plural(s.SA, "ace")}`, s.SA + s.SE], ["Serve in", fmtPct(s.serveIn), `${s.SE} serve errors`, s.serveIn != null ? 1 : 0],
    ["Pass average", s.R ? fmtAvg(s.passAvg) : "—", `0–3 scale, ${plural(s.R, "pass", "passes")}`, s.R], ["Digs / set", fmtNum(s.dps, 2), `${plural(s.D, "dig")}`, s.D], ["Blocks / set", fmtNum(s.bps, 2), `${s.BS} solo, ${s.BA} assists${s.BT ? `, ${s.BT} touches` : ""}`, s.BS + s.BA], ["Assists / set", fmtNum(s.aps, 2), `${s.AST} assists`, s.AST],
  ];
  // how they hit off a good pass and off a bad one, when the staff tracked enough of both
  const sys = (l: { K: number; E: number; TA: number } | undefined) => (l && l.TA ? fmtHit((l.K - l.E) / l.TA) : "—");
  if (s.inSys && s.outSys && s.inSys.TA >= 10 && s.outSys.TA >= 10) tiles.splice(2, 0,
    ["In-system hitting", sys(s.inSys), `off a 2 or 3 pass, ${plural(s.inSys.TA, "swing")}`, s.inSys.TA], ["Out-of-system hitting", sys(s.outSys), `off a bad pass or scramble, ${plural(s.outSys.TA, "swing")}`, s.outSys.TA]);
  if (s.backRow && s.backRow.TA >= 10) tiles.push(["Back-row hitting", sys(s.backRow), `from the back row, ${plural(s.backRow.TA, "swing")}`, s.backRow.TA]);
  const shown = tiles.filter((x) => x[3] > 0);
  const measure: [string, string | undefined][] = [["Height", p.height], ...physOf(pr, "Reach and jump"), ["Dominant hand", pr.hand], ["GPA", pr.gpa], ["Club", pr.club]];
  const power = [...physOf(pr, "Speed"), ...physOf(pr, "Strength")];
  const contact = mail(pr.email);
  type G = RecruitData["games"][number];
  const allCols: [string, (g: G) => string | number, (g: G) => number][] = [["SP", (g) => g.sets, () => 1], ["K", (g) => g.K, (g) => g.K + g.TA], ["E", (g) => g.AE, (g) => g.TA], ["TA", (g) => g.TA, (g) => g.TA], ["Hit%", (g) => (g.TA ? fmtHit((g.K - g.AE) / g.TA) : "–"), (g) => g.TA],
    ["A", (g) => g.SA, (g) => g.SA + g.SE], ["Rec", (g) => g.R, (g) => g.R], ["Pass", (g) => (g.R ? fmtAvg(g.RS / g.R) : "–"), (g) => g.R], ["D", (g) => g.D, (g) => g.D], ["Blk", (g) => g.BS + g.BA, (g) => g.BS + g.BA], ["Ast", (g) => g.AST, (g) => g.AST]];
  // columns the staff never recorded for this player are left out
  const cols = allCols.filter(([, , has]) => games.some((g) => has(g) > 0)).map(([h, f]) => [h, f] as [string, (g: G) => string | number]);
  return <Shell crumb={t.name}>
    <section className="rc-hero">
      {p.photo ? <span className="rc-photo"><img src={p.photo} alt={`${p.first} ${p.last}`} /><b aria-label={"Number " + p.num}>#{p.num}</b></span> : <span className="rc-num" aria-label={"Number " + p.num}>{p.num}</span>}
      <div className="rc-id"><h1>{p.first} {p.last}</h1>
        <p className="rc-meta">{[p.grad ? "Class of " + p.grad : "", p.pos, p.height].filter(Boolean).join(" · ")}</p>
        <p className="rc-meta">{[t.name, t.level, pr.club ? "Club: " + pr.club : ""].filter(Boolean).join(" · ")}</p></div>
      <div className="rc-acts">{contact && <a className="btn primary" href={contact}>Email {p.first}</a>}<button className="btn" onClick={() => print()}>Print or save PDF</button></div>
    </section>
    {!!d.data.ranks?.length && <ul className="rc-ranks" aria-label="Team ranks">{d.data.ranks.map((r) => <li key={r.label}><b>{ord(r.rank)}</b> on the team in {r.label}<small> of {r.of}</small></li>)}</ul>}
    <p className="rc-verified"><b>✓ Verified stats</b> recorded live by {t.name}'s coaching staff{t.season ? ` · ${t.season}` : ""} · {s.matches} {s.matches === 1 ? "match" : "matches"}, {s.sets} sets · updated {day(d.data.updated)}</p>
    {(clips.length > 0 || fullVideo.length > 0) && <section className="rc-card"><h2>Highlights</h2>
      {clips.length > 0 && <ClipPlayer clips={clips} title={`${clips.length} plays from tracked matches`} />}
      {fullVideo.length > 0 && <div style={{ marginTop: clips.length ? 14 : 0 }}><ClipPlayer clips={fullVideo} title="Highlight video" /></div>}
      {video && vk === "other" && <p><a href={video} target="_blank" rel="noopener">Watch the highlight video</a></p>}
      <ul className="rc-print-clips">{clips.map((c) => <li key={c.id}>{c.label} · vs {c.opp} · {day(c.date)}</li>)}</ul>
    </section>}
    {shown.length > 0 && <section className="rc-card"><h2>Season numbers</h2><div className="rc-tiles">{shown.map(([l, v, sub]) => <div key={l}><span>{l}</span><b>{v}</b><small>{sub}</small></div>)}</div></section>}
    <div className="rc-two">
      {measure.some(([, v]) => v) && <section className="rc-card"><h2>Measurables and academics</h2><dl className="rc-dl">{measure.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>}
      {power.length > 0 && <section className="rc-card"><h2>Speed and strength{pr.tested ? <small className="rc-tested"> · {pr.tested}</small> : null}</h2><dl className="rc-dl">{power.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>}
      <section className="rc-card"><h2>Contact</h2><dl className="rc-dl">
        {pr.email && <div><dt>Player email</dt><dd>{contact ? <a href={contact}>{pr.email}</a> : pr.email}</dd></div>}
        {pr.phone && <div><dt>Player phone</dt><dd><a href={"tel:" + pr.phone.replace(/[^\d+]/g, "")}>{pr.phone}</a></dd></div>}
        {pr.coachContact && <div><dt>Coach</dt><dd>{pr.coachContact}</dd></div>}
        {!pr.email && !pr.phone && !pr.coachContact && <p className="rc-note">Contact the player through {t.name}'s coaching staff.</p>}
      </dl></section>
    </div>
    {pr.about && <section className="rc-card"><h2>About {p.first}</h2><p className="rc-about">{pr.about}</p></section>}
    {games.length > 0 && <section className="rc-card"><h2>Game log</h2><div className="tbl rc-log"><table>
      <thead><tr><th className="l">Date</th><th className="l">Opponent</th><th className="l">Result</th>{cols.map(([h]) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{games.map((g, i) => <tr key={i}><td className="l">{day(g.date)}</td><td className="l">{g.opp}</td><td className="l">{g.res}</td>{cols.map(([h, f]) => <td key={h}>{f(g)}</td>)}</tr>)}</tbody>
    </table></div><p className="rc-note">SP sets played · Hit% (kills − errors) ÷ attempts · Pass on a 0–3 scale · Blk = solo + half of each assist.</p></section>}
  </Shell>;
}

/* ---------- a team's recruiting board ---------- */
interface BoardRow { code: string; updated_at: string; player: RecruitData["player"]; profile: { club?: string; video?: string }; season: RecruitData["season"]; clips: number }
function Board({ code }: { code: string }) {
  const { d, err } = useRpc<{ team: { name: string; level: string } | null; players: BoardRow[] }>("recruit_board", code, (r) => !!r.team, "This recruiting board isn't shared right now. Ask the coach for a current link.");
  const [grad, setGrad] = useState(""), [pos, setPos] = useState("");
  useEffect(() => { if (d?.team) document.title = `${d.team.name} recruiting · FloorCall Recruit`; }, [d]);
  if (!d) return <Shell><p className="rc-empty">{err || "Loading the board…"}</p></Shell>;
  const grads = [...new Set(d.players.map((x) => x.player.grad).filter(Boolean))].sort() as number[];
  const poss = [...new Set(d.players.map((x) => x.player.pos).filter(Boolean))].sort();
  const rows = d.players.filter((x) => (!grad || String(x.player.grad) === grad) && (!pos || x.player.pos === pos)).sort((a, b) => (a.player.grad || 9999) - (b.player.grad || 9999) || a.player.last.localeCompare(b.player.last));
  const key = (x: BoardRow): [string, string][] => { const s = x.season, p = x.player.pos;
    if (p === "S") return [["Ast/set", fmtNum(s.aps, 2)], ["Aces/set", fmtNum(s.acesPs, 2)], ["Digs/set", fmtNum(s.dps, 2)]];
    if (p === "L" || p === "DS") return [["Pass", s.R ? fmtAvg(s.passAvg) : "—"], ["Digs/set", fmtNum(s.dps, 2)], ["Serve in", fmtPct(s.serveIn)]];
    if (p === "MB") return [["Kills/set", fmtNum(s.kps, 2)], ["Hit%", s.TA ? fmtHit(s.hitting) : "—"], ["Blk/set", fmtNum(s.bps, 2)]];
    return [["Kills/set", fmtNum(s.kps, 2)], ["Hit%", s.TA ? fmtHit(s.hitting) : "—"], ["Pass", s.R ? fmtAvg(s.passAvg) : "—"]]; };
  return <Shell crumb={d.team?.name}>
    <section className="rc-boardhead"><h1>{d.team?.name}</h1><p>{d.team?.level ? d.team.level + " · " : ""}Recruiting board · {d.players.length} {d.players.length === 1 ? "player" : "players"} with verified stats</p></section>
    {d.players.length > 1 && <div className="rc-filters">
      <label>Class <select className="input" value={grad} onChange={(e) => setGrad(e.target.value)}><option value="">All</option>{grads.map((g) => <option key={g} value={g}>{g}</option>)}</select></label>
      <label>Position <select className="input" value={pos} onChange={(e) => setPos(e.target.value)}><option value="">All</option>{poss.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
    </div>}
    {rows.length ? <div className="rc-grid">{rows.map((x) => <a key={x.code} className="rc-pc" href={`#/p/${x.code}`}>
      <span className="rc-num sm">{x.player.num}</span>
      <span className="rc-pc-id"><b>{x.player.first} {x.player.last}</b><small>{[x.player.grad ? "Class of " + x.player.grad : "", x.player.pos, x.player.height].filter(Boolean).join(" · ")}</small>{x.profile.club && <small>Club: {x.profile.club}</small>}</span>
      <span className="rc-pc-k">{key(x).map(([l, v]) => <span key={l}><b>{v}</b><small>{l}</small></span>)}</span>
      <span className="rc-pc-f">{x.clips ? `▶ ${x.clips} highlight clips` : "Stats only"} · {x.season.sets} sets</span>
    </a>)}</div> : <p className="rc-empty">{d.players.length ? "No players match those filters." : "No profiles are shared yet."}</p>}
  </Shell>;
}

function Landing() {
  const [code, setCode] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const go = async () => {
    const c = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, ""); if (c.length < 4) { setErr("Codes are 6 letters and numbers."); return; }
    setBusy(true); setErr("");
    try { const p: any = await rpc("recruit_view", { share: c }, true); if (p?.html || p?.data) { location.hash = "#/p/" + c; return; } const b: any = await rpc("recruit_board", { share: c }, true); if (b?.team) { location.hash = "#/b/" + c; return; } setErr("No profile or board uses that code."); }
    catch (e) { setErr(tooMany(e) ? TOO_MANY : "Couldn't check the code. Check your connection."); }
    setBusy(false);
  };
  return <Shell><section className="rc-landing">
    <h1>Verified stats and film for high school and club volleyball recruits.</h1>
    <p>Every number on a FloorCall Recruit profile was recorded live by the player's own coaching staff, match by match, with clips of the plays behind them. Profiles are shared only with the family's permission.</p>
    <form className="rc-code" onSubmit={(e) => { e.preventDefault(); go(); }}><label htmlFor="rc-code">Profile or board code</label>
      <div><input id="rc-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="K7Q2XM" maxLength={12} autoComplete="off" spellCheck={false} /><button className="btn primary" disabled={busy}>{busy ? "Finding…" : "Open"}</button></div>
      {err && <p className="rc-err" role="alert">{err}</p>}</form>
  </section>
  <section className="rg-athletes" aria-labelledby="rg-ath">
    <h2 id="rg-ath">Getting recruited? Start here.</h2>
    <div className="rg-tiles">
      <a href="#/guide"><b>Recruiting guide</b><span>What coaches look for, what to have ready, and what to do each year of high school.</span></a>
      <a href="#/schools"><b>My schools</b><span>Your list of programs, where things stand with each, and the next step.</span></a>
      <a href="#/eligibility"><b>College eligibility</b><span>Your core classes checked against the NCAA Division I and II and NAIA rules, year by year.</span></a>
      <a href="#/emails"><b>Emails to coaches</b><span>First emails, tournament schedules, follow-ups and thank-yous, written from your details.</span></a>
      <a href="#/studio"><b>Reel Studio</b><span>Drop in clips or a whole game and get a best-of plus a video for each skill, all at once.</span></a>
    </div>
    <p className="rc-note">Part of your FloorCall account. Your film never leaves your device.</p>
    <CodeBox site="recruit" />
  </section>
  {COLLEGE_SEARCH && <p className="rc-note rg-college">College coach? <a href="#/college">Search players whose families chose to be found</a>, and write to their coaches.</p>}</Shell>;
}

function RecruitApp() {
  const r = useRoute();
  if (r[0] === "p" && r[1]) return <Profile key={r[1]} code={r[1].toUpperCase()} />;
  if (r[0] === "b" && r[1]) return <Board key={r[1]} code={r[1].toUpperCase()} />;
  if (r[0] === "college" && COLLEGE_SEARCH) return <College Shell={Shell} />;
  // a player's profile and a team's board stay open: the family shares them with college coaches
  const gated = (el: any) => (!cloudAvailable() || currentUser() ? el : <Shell><SiteGate name="FloorCall Recruit" kind="athlete" what="Recruiting for volleyball players: a profile with stats your coach recorded live, a step-by-step recruiting guide, emails to college coaches, and highlight reels."
    points={["A recruiting profile your coach shares with one link", "Emails to college coaches, written from your stats", "Reel Studio: cut your own highlight video", "College coaches open your profile link without an account"]}>{null}</SiteGate></Shell>);
  if (r[0] === "guide") return gated(<GuidePage Shell={Shell} />);
  if (r[0] === "emails") return gated(<EmailsPage Shell={Shell} />);
  if (r[0] === "schools") return gated(<SchoolsPage Shell={Shell} />);
  if (r[0] === "studio") return gated(<StudioPage Shell={Shell} />);
  if (r[0] === "eligibility") return gated(<EligibilityPage Shell={Shell} />);
  return gated(<Landing />);
}
watchErrors();
// back from a "confirm your email" link: finish signing in, then the college coach page
// a sign-in link from an email (new-device check, or the college coach sign-up) lands here with #access_token=…
const start = () => createRoot(document.getElementById("root")!).render(<RecruitApp />);
if (/access_token=|error_description=/.test(location.hash)) consumeAuthRedirect(COLLEGE_SEARCH ? "#/college" : "#/").catch(() => null).finally(start); else start();
