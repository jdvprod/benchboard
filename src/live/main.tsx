/** FloorCall Live: the public site for families and fans. Scores are open to anyone with the link; following a team
 * (notifications, Your teams on every device) and team film sessions need a free account.
 *   #/t/CODE            team hub (season link)       #/t/CODE/m/MATCH  a game from the team hub
 *   #/t/CODE/p/PLAYER   a player's season            #/g/CODE          a single game link
 *   #/guide             the family guide (also #/t/CODE/guide, with the team's wait rule)
 *   #/work              the work-duty guide for players (also #/t/CODE/work)
 *   #/h/CODE            a stats helper link (a parent tracks one match)
 *   #/                  enter a code from the coach */
import { AccountButton } from "../cloud/AccountPanel";
import { contactUrl } from "../cloud/links";
import "../styles/app.css";
import "./live.css";
import "../ui/sitebar.css";
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { watchErrors } from "../app/errors";
import { getLang, initLang, Lang, setLang, tr } from "../lib/i18n";
import { cloudAvailable, consumeAuthRedirect, currentUser, rpc, TOO_MANY, tooMany, updateMeta, userMeta } from "../cloud/client";
import { applyTheme } from "../app/theme";
import { useWakeLock } from "../ui/wakeLock";
import { Scoreboard } from "./Scoreboard";
import { Game, replayOf, useSeason, useWatch } from "./data";
import { GameView } from "./GameView";
import { TeamHub } from "./TeamHub";
import { FamilyGuide } from "./Guide";
import { WorkGuide } from "./WorkGuide";
import { TeamLogo } from "../ui/Logo";
import { DemoGame } from "./Demo";
const QuickScore = lazy(() => import("./QuickScore").then((m) => ({ default: m.QuickScore })));
const FilmSessionView = lazy(() => import("./FilmSession").then((m) => ({ default: m.FilmSessionView })));
const BeachApp = lazy(() => import("../beach/BeachApp").then((m) => ({ default: m.BeachApp })));
const LessonsApp = lazy(() => import("../lessons/LessonsApp").then((m) => ({ default: m.LessonsApp })));
const HelperRoute = lazy(() => import("./Helper").then((m) => ({ default: m.HelperRoute })));
import { Followed, forgetTeam, myTeams, rememberTeam, syncFollowed } from "./follow";
import { MiniAuth, SignedIn } from "../cloud/MiniAuth";
import { SiteSwitch } from "../ui/SiteSwitch";

const parse = () => (location.hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean));
const query = () => location.hash.split("?")[1] || "";
function useRoute() { const [r, setR] = useState(parse()); useEffect(() => { const f = () => { setR(parse()); window.scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []); return r; }
const freshText = (got: number, err: string) => err ? err : !got ? "" : Date.now() - got < 15000 ? tr("Updated just now") : tr("Updated {n}s ago", { n: Math.round((Date.now() - got) / 1000) });
function useTick(ms = 1000) { const [, set] = useState(0); useEffect(() => { const t = setInterval(() => set((x) => x + 1), ms); return () => clearInterval(t); }, [ms]); }

function Shell({ team, children, home }: { team?: string; children: any; home?: string }) {
  return <div className="lv">
    <header className="lv-top"><a className="lv-brand" href={home || "#/"} aria-label="FloorCall Live home"><img className="brandmark" src="../brand/mark-black.png" alt="" width="26" height="26" /><b>FloorCall</b><span>Live</span></a>{team && <span className="lv-top-team">{team}</span>}<SiteSwitch here="live" label={tr} /><AccountButton from="live" /></header>
    <main className="lv-main">{children}</main>
    <footer className="lv-foot">{tr("Stats recorded by the team's coaches with FloorCall")} · <a href="../legal/privacy.html">{tr("Privacy")}</a> · <a href="../legal/terms.html">{tr("Terms")}</a> · <a href={contactUrl("live")}>{tr("Help")}</a>
      <div className="lv-lang" role="group" aria-label="Language / Idioma">{([["en", "English"], ["es", "Español"]] as [Lang, string][]).map(([k, l]) => <button key={k} aria-pressed={getLang() === k} onClick={() => { setLang(k); location.reload(); }}>{l}</button>)}</div></footer>
  </div>;
}

function TeamRoute({ code, rest }: { code: string; rest: string[] }) {
  const { d, err, got } = useSeason(code); useTick();
  useEffect(() => { if (d?.team) { document.title = `${d.team.name} · FloorCall Live`; if (d.team.color) applyTheme(d.team.color, "system", "normal", "dark"); } }, [d?.team?.name, d?.team?.color]);
  useWakeLock(!!d?.matches.some((m) => m.status === "live") && rest[0] === "m");
  useEffect(() => { if (d?.team) rememberTeam({ code, name: d.team.name, logo: d.team.logo || null }); }, [code, d?.team?.name, d?.team?.logo]);
  if (!d) return <Shell><p className="lv-empty">{err || tr("Loading…")}</p></Shell>;
  const view = rest[0] === "m" ? { match: rest[1] } : rest[0] === "p" ? { player: rest[1] } : { tab: rest[0] };
  return <Shell team={d.team?.name} home={`#/t/${code}`}><TeamHub code={code} d={d} fresh={freshText(got, err)} view={view} /></Shell>;
}

function GameRoute({ code }: { code: string }) {
  const { d, err, got } = useWatch(code); useTick();
  useEffect(() => { if (d?.team) { document.title = `${d.team.name} vs ${d.match.opp} · FloorCall Live`; if (d.team.color) applyTheme(d.team.color, "system", "normal", "dark"); } }, [d?.team?.name, d?.match?.opp]);
  useWakeLock(d?.match?.status === "live");
  if (!d) return <Shell><p className="lv-empty">{err || tr("Loading the game…")}</p></Shell>;
  const g: Game = { m: d.match, R: replayOf(d.match, d.logs || []) };
  return <Shell team={d.team?.name}><GameView g={g} team={d.team?.name || "Us"} players={d.players} fresh={freshText(got, err)} logo={d.team?.logo} code={code} /></Shell>;
}

function Landing() {
  const [code, setCode] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [mine, setMine] = useState(myTeams), [signin, setSignin] = useState(false);
  // opened from the Home Screen with one team followed: straight to it
  useEffect(() => { if (mine.length === 1 && matchMedia("(display-mode: standalone)").matches) location.replace(`#/t/${mine[0].code}`); }, []);
  // teams followed on another device with this account
  useEffect(() => {
    const missing = (currentUser() && userMeta().teams || []).filter((c) => !mine.some((t) => t.code === c)).slice(0, 8);
    if (!missing.length || !cloudAvailable()) return;
    Promise.all(missing.map((c) => rpc("season_view", { share: c }, true).then((v: any) => v?.team ? { code: c, name: v.team.name, logo: v.team.logo || null } : null).catch(() => null)))
      .then((got) => { const add = got.filter(Boolean) as Followed[]; if (!add.length) return; try { localStorage.setItem("bbl-teams", JSON.stringify([...myTeams(), ...add].slice(0, 12))); } catch { /* private window */ } setMine(myTeams()); });
  }, []);
  const go = async () => {
    const c = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, ""); if (c.length < 4) { setErr(tr("Codes are 6 letters and numbers, like K7Q2XM.")); return; }
    if (!cloudAvailable()) { setErr(tr("This site isn't connected yet.")); return; }
    setBusy(true); setErr("");
    try {
      if (/^H[A-Z0-9]{9}$/.test(c)) { const h: any = await rpc("helper_open", { c }, true); if (h?.match) { location.hash = `#/h/${c}`; return; } }
      const s: any = await rpc("season_view", { share: c }, true); if (s?.team) { location.hash = `#/t/${c}`; return; }
      const w: any = await rpc("watch", { share: c }, true); if (w?.match) { location.hash = `#/g/${c}`; return; }
      setErr(tr("No team or game uses that code. Check it with the coach."));
    } catch (e) { setErr(tooMany(e) ? tr(TOO_MANY) : tr("Couldn't check the code. Check your connection.")); }
    setBusy(false);
  };
  return <Shell><section className="lv-hero">
    <h1>{tr("Follow the game, point by point.")}</h1>
    <p>{tr("Live scores, box scores and player stats, straight from the bench. Enter the code your coach shared, or open their link.")}</p>
    <form className="lv-code" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <label htmlFor="code">{tr("Team or game code")}</label>
      <div><input id="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="K7Q2XM" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} /><button className="btn primary" disabled={busy}>{tr(busy ? "Finding…" : "Follow")}</button></div>
      {err && <p className="lv-err" role="alert">{err}</p>}
    </form>
    <p className="lv-demo-link"><a href="#/demo">{tr("No code? Watch a demo game")}</a></p>
    <p className="lv-demo-link"><a href="#/score">{tr("Just need a scoreboard? Keep score for any game")}</a></p>
    <p className="lv-demo-link"><a href="#/guide">{tr("New to club volleyball? Read the family guide")}</a></p>
    <p className="lv-demo-link"><a href="#/lessons">{tr("Private lessons or a clinic? See your lessons")}</a></p>
    {cloudAvailable() && (currentUser() ? <SignedIn t={tr} onOut={() => location.reload()} />
      : signin ? <MiniAuth kind="parent" title={tr("Sign in to see your teams on this phone")} sub={tr("Your teams follow your account to every phone.")} t={tr} onIn={() => location.reload()} />
      : <button className="ma-link lv-signin" onClick={() => setSignin(true)}>{tr("Sign in to see your teams on this phone")}</button>)}
    {mine.length > 0 && <section className="lv-mine" aria-label={tr("Your teams")}><h2>{tr("Your teams")}</h2>
      <ul>{mine.map((t) => <li key={t.code}><a href={`#/t/${t.code}`}><TeamLogo src={t.logo} name={t.name} size={40} /><b>{t.name}</b><span aria-hidden="true">›</span></a>
        <button className="lv-x" aria-label={tr("Remove {team}", { team: t.name })} onClick={() => { forgetTeam(t.code); setMine(myTeams()); }}>×</button></li>)}</ul></section>}
  </section></Shell>;
}

function LiveApp() {
  const r = useRoute();
  // old stream-overlay links open the normal page
  if ((r[0] === "t" || r[0] === "g") && r[1] && r[2] === "overlay") return r[0] === "t" ? <TeamRoute key={r[1]} code={r[1].toUpperCase()} rest={[]} /> : <GameRoute key={r[1]} code={r[1].toUpperCase()} />;
  if (r[0] === "t" && r[1] && r[2] === "tv") return <Scoreboard key={r[1]} code={r[1].toUpperCase()} />;
  if (r[0] === "t" && r[1]) return <TeamRoute key={r[1]} code={r[1].toUpperCase()} rest={r.slice(2)} />;
  if (r[0] === "g" && r[1]) return <GameRoute key={r[1]} code={r[1].toUpperCase()} />;
  if (r[0] === "h" && r[1]) return <Suspense fallback={null}><HelperRoute key={r[1]} code={r[1].toUpperCase()} Shell={Shell} /></Suspense>;
  if (r[0] === "guide") return <Shell><FamilyGuide back={{ href: "#/", label: tr("FloorCall Live") }} /></Shell>;
  if (r[0] === "work") return <Shell><WorkGuide back={{ href: "#/", label: tr("FloorCall Live") }} /></Shell>;
  if (r[0] === "demo") return <DemoGame Shell={Shell} />;
  if (r[0] === "score") return <Suspense fallback={null}><QuickScore /></Suspense>;
  // beach matches being scored and shared box scores; athletes' and parents' private lessons and clinic sign-ups
  if (r[0] === "beach") return <Shell><Suspense fallback={null}><BeachApp publicOnly /></Suspense></Shell>;
  if (r[0] === "lessons") return <Shell><Suspense fallback={null}><LessonsApp where="live" /></Suspense></Shell>;
  if (r[0] === "film" && r[1]) return <Suspense fallback={null}><FilmSessionView key={r[1]} code={r[1].toUpperCase()} Shell={Shell} /></Suspense>;
  return <Landing />;
}

watchErrors();
initLang();
syncFollowed();
// a sign-in link from an email (new-device check) lands here with #access_token=…
const start = () => createRoot(document.getElementById("root")!).render(<LiveApp />);
if (/access_token=|error_description=/.test(location.hash)) consumeAuthRedirect("#/").catch(() => null).finally(start); else start();
