import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { all, archiveTeam, liveTeams, currentMatch, matchesOf, setPrefs, state, team, useVersion } from "../data/store";
import { go, useRoute } from "./router";
import { siteUrl } from "../cloud/links";
import { applyTheme } from "./theme";
import { Scoreboard } from "./Scoreboard";
import { openSearch, QuickSearch } from "./QuickSearch";
import { Icon } from "../ui/icons";
import { Toast } from "../ui/kit";
import { TrackPage } from "../features/track/TrackPage";
import { Home } from "../features/home/Home";
import { SitesMenu } from "./SitesMenu";
import { TeamMenu } from "./TeamMenu";
import { Welcome } from "../features/team/Welcome";
import { createSampleTeam } from "../data/seed";
import { ErrorBoundary } from "./ErrorBoundary";
import { TermsGate } from "../cloud/AuthPage";
import { JoinPage } from "../cloud/CloudCard";
import { COACH_ONLY, isViewer } from "./viewAs";
import { setUi, ui } from "./ui";
import { Feature } from "./flags";
import { can } from "./plan";
/** Pages that are part of the Team plan once billing is on (the free tier keeps the rest). */
const PAID_PAGES: Record<string, Feature | undefined> = { matchup: "scouting", film: "film", practice: "practice", club: "club", motion: "motion" };
import { Paywall } from "./Paywall";
import { AppAccess } from "../cloud/AccessNote";
import { NotesPage } from "../features/notes/NotesPage";
import { AccountChip, AccountPage, AuthPage, skipAccounts, syncDot, wantsAuthGate } from "../cloud/AuthPage";
import { needsTermsAgreement, currentUser } from "../cloud/client";

// Pages other than Track and Team load on first visit (then stay cached for offline use), so the app opens fast on gym wifi.
const LineupPage = lazy(() => import("../features/lineup/LineupPage").then((m) => ({ default: m.LineupPage })));
const FormationsPage = lazy(() => import("../features/formations/FormationsPage").then((m) => ({ default: m.FormationsPage })));
const BeachApp = lazy(() => import("../beach/BeachApp").then((m) => ({ default: m.BeachApp })));
const LessonsApp = lazy(() => import("../lessons/LessonsApp").then((m) => ({ default: m.LessonsApp })));
const LinkJoin = lazy(() => import("../features/track/LinkPhones").then((m) => ({ default: m.LinkJoin })));
const LinkReturn = lazy(() => import("../features/track/LinkPhones").then((m) => ({ default: m.LinkReturn })));
const MotionPage = lazy(() => import("../features/motion/MotionPage").then((m) => ({ default: m.MotionPage })));
const FilmRoom = lazy(() => import("../features/film/FilmRoom").then((m) => ({ default: m.FilmRoom })));
const TournamentPage = lazy(() => import("../features/tournament/TournamentPage").then((m) => ({ default: m.TournamentPage })));
const MatchupPage = lazy(() => import("../features/matchup/MatchupPage").then((m) => ({ default: m.MatchupPage })));
const PracticePage = lazy(() => import("../features/practice/PracticePage").then((m) => ({ default: m.PracticePage })));
const StatsPage = lazy(() => import("../features/stats/StatsPage").then((m) => ({ default: m.StatsPage })));
const CourtPage = lazy(() => import("../features/court/CourtPage").then((m) => ({ default: m.CourtPage })));
const SettingsPage = lazy(() => import("../features/settings/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const PlayerPage = lazy(() => import("../features/player/PlayerPage").then((m) => ({ default: m.PlayerPage })));
const LivePage = lazy(() => import("../features/live/LivePage").then((m) => ({ default: m.LivePage })));
const HelpPage = lazy(() => import("../features/help/HelpPage").then((m) => ({ default: m.HelpPage })));
const BenchPage = lazy(() => import("../features/bench/BenchPage").then((m) => ({ default: m.BenchPage })));
const AdminPage = lazy(() => import("../features/admin/AdminPage").then((m) => ({ default: m.AdminPage })));
const TryoutsPage = lazy(() => import("../features/tryouts/TryoutsPage").then((m) => ({ default: m.TryoutsPage })));
const JoinTryout = lazy(() => import("../features/tryouts/TryoutsPage").then((m) => ({ default: m.JoinTryout })));
const TeamPage = lazy(() => import("../features/team/TeamPage").then((m) => ({ default: m.TeamPage })));
const CalendarPage = lazy(() => import("../features/calendar/CalendarPage").then((m) => ({ default: m.CalendarPage })));
const ArchivePage = lazy(() => import("../features/archive/ArchivePage").then((m) => ({ default: m.ArchivePage })));
const ClubPage = lazy(() => import("../features/club/ClubPage").then((m) => ({ default: m.ClubPage })));
const Wait = () => <div className="page"><p className="empty" style={{ padding: 24 }}>Loading…</p></div>;

const HOST_THEME = typeof document !== "undefined" ? document.documentElement.getAttribute("data-theme") : null;
/** The sections, grouped. The sidebar shows the groups with a heading each (the last group folds away under More);
 * the phone's bottom bar shows only PHONE_TABS and puts everything else on a More sheet. */
const NAV_GROUPS: { h: string; items: [string, string][]; more?: boolean }[] = [
  { h: "", items: [["home", "Home"], ["track", "Track"], ["stats", "Stats"], ["calendar", "Calendar"]] },
  { h: "Plan", items: [["lineup", "Lineup"], ["matchup", "Matchup"], ["practice", "Practice"], ["court", "Court"], ["notes", "Notes"]] },
  { h: "Team and video", items: [["team", "Team"], ["film", "Film"], ["motion", "Motion"]] },
  { h: "More", more: true, items: [["bench", "Bench"], ["live", "Live"], ["beach", "Beach"], ["lessons", "Lessons"]] },
];
const NAV: [string, string][] = NAV_GROUPS.flatMap((g) => g.items);
const PHONE_TABS = ["home", "track", "stats", "practice"];


export function App() {
  useVersion();
  const route = useRoute(), t = team();
  useEffect(() => { applyTheme(t?.color || "#2A78AE", state.prefs.theme, state.prefs.size, HOST_THEME); }, [t?.color, state.prefs.theme, state.prefs.size]);
  useEffect(() => { document.body.classList.toggle("nav-mini", !!state.prefs.navMini); }, [state.prefs.navMini]);
  // public pages moved to their own sites: FloorCall Live and FloorCall Recruit (old links keep working)
  if ((route.page === "watch" || route.page === "season" || route.page === "recruit") && route.id) {
    location.replace(siteUrl(route.page === "recruit" ? "recruit" : "live", (route.page === "watch" ? "g/" : route.page === "season" ? "t/" : "p/") + route.id));
    return <Wait />;
  }
  if (!state.ready) return <div className="content"><p className="empty" style={{ padding: 24 }}>Loading…</p></div>;
  const user = currentUser();
  // linking phones with no internet: these open from a QR code, before any sign-in (there may be no signal to sign in with)
  if ((route.page === "link" || route.page === "linked") && route.id)
    return <><div className="content solo"><Suspense fallback={<Wait />}>{route.page === "link" ? <LinkJoin payload={route.id} /> : <LinkReturn payload={route.id} />}</Suspense></div><Toast /></>;
  if (route.page === "sample") {
    // from the product page: open straight into a full sample season
    setTimeout(() => {
      const existing = all("teams").find((x) => x.sample);
      if (existing) setPrefs({ teamId: existing.id }); else createSampleTeam(route.id === "season" ? 80 : 0); // #/sample/season: a long season
      if (!user) skipAccounts();
      location.replace("#/home");
    }, 0);
    return <div className="content"><p className="empty" style={{ padding: 24 }}>Loading the sample season…</p></div>;
  }
  // an assistant rating at someone else's tryout needs no team of their own (the page signs them in itself)
  if (route.page === "tryout-join" || (route.page === "tryouts" && route.id?.startsWith("tj-") && user && !t))
    return <><div className="content solo"><Suspense fallback={<Wait />}>{route.page === "tryout-join" ? <JoinTryout code={route.id || ""} /> : <TryoutsPage id={route.id} />}</Suspense></div><Toast /></>;
  if (!user && (route.page === "account" || (route.page === "join" && route.id && wantsAuthGate()))) {
    if (route.page === "join" && route.id) try { sessionStorage.setItem("bs-join", route.id); } catch { /* ignore */ }
    return <><AuthPage key={route.id || "a"} initial={route.id === "signup" || route.page === "join" ? "signup" : "signin"} onSkip={() => { skipAccounts(); location.hash = "#/home"; }} /><Toast /></>;
  }
  if (route.page === "account" && route.id === "new-password") return <><AuthPage initial="newpw" /><Toast /></>;
  if (user && needsTermsAgreement()) return <><TermsGate /><Toast /></>;
  // an account is required (the sample season from the product page can be explored first)
  if (!user && wantsAuthGate() && !(t && t.sample)) return <><AuthPage initial={all("teams").some((x) => !x.sample) ? "signin" : "signup"} onSkip={skipAccounts} /><Toast /></>;
  if (!t && (route.page === "beach" || route.page === "lessons"))
    return <><div className="content solo"><p className="solo-back"><a href="#/home">FloorCall home</a></p><Suspense fallback={<Wait />}>{route.page === "beach" ? <BeachApp /> : <LessonsApp where="app" />}</Suspense></div><Toast /></>;
  if (!t) {
    if (route.page === "join" && route.id && user) return <><div className="content"><JoinPage code={route.id} /></div><Toast /></>;
    // every team archived: the new-team screen, with the Archive a tap away
    if (route.page === "archive" && all("teams").length) return <><div className="content"><Suspense fallback={null}><ArchivePage /></Suspense><p style={{ marginTop: 16 }}><a href="#/home">Set up a new team</a></p></div><Toast /></>;
    return <>{wantsAuthGate() ? <AuthPage onSkip={skipAccounts} /> : <Welcome />}{user && <AppAccess />}<Toast /></>;
  }

  // View-only members (players and families) get the team's stats, never the coaching tools
  const viewer = !!t && isViewer(t.id);
  const page = viewer && COACH_ONLY.includes(route.page) ? "home" : route.page;
  const showBoard = !!currentMatch() && ["track", "practice", "lineup", "formations", "stats", "court", "matchup"].includes(page) && !(page === "practice" && currentMatch()?.kind === "match");
  const teams = all("teams").sort((a, b) => a.createdAt - b.createdAt);
  let body;
  switch (page) {
    case "club": body = <ClubPage />; break;
    case "archive": body = <ArchivePage />; break;
    case "calendar": body = <CalendarPage />; break;
    case "notes": body = <NotesPage to={route.id} />; break;
    case "tryouts": body = <TryoutsPage id={route.id} />; break;
    case "tryout-join": body = <JoinTryout code={route.id || ""} />; break;
    case "lineup": body = <LineupPage />; break;
    case "formations": body = <FormationsPage />; break;
    case "labs": body = <SettingsPage />; break; // Labs moved: formations are under Lineup, the rest is in Settings
    case "film": body = <FilmRoom id={route.id} />; break;
    case "motion": body = <MotionPage />; break;
    case "beach": body = <div className="page"><BeachApp /></div>; break;
    case "lessons": body = <div className="page"><LessonsApp where="app" /></div>; break;
    case "matchup": body = <MatchupPage id={route.id} />; break;
    case "tournament": body = <TournamentPage id={route.id} />; break;
    case "join": body = <JoinPage code={route.id || ""} />; break;
    case "account": body = <AccountPage />; break;
    case "practice": body = <PracticePage id={route.id} />; break;
    case "stats": body = <StatsPage />; break;
    case "court": body = <CourtPage />; break;
    case "team": body = <TeamPage sub={route.id} />; break;
    case "settings": body = <SettingsPage />; break;
    case "help": body = <HelpPage key={route.id || "all"} id={route.id} />; break;
    case "admin": body = <AdminPage />; break;
    case "player": body = <PlayerPage id={route.id!} />; break;
    case "live": body = <LivePage />; break;
    case "bench": body = <BenchPage />; break;
    case "track": body = <TrackPage />; break;
    // opening the app mid-match (no page in the link) goes straight back to the match
    default: body = <div className="page"><Home /></div>;
  }
  return <>
    <nav className="nav" aria-label="Sections">
      <div className="brand"><img className="brandmark" src="brand/mark-white.png" alt="" width="28" height="28" /><b>FloorCall</b></div>
      <div className="teamswitch"><TeamMenu compact={!!state.prefs.navMini} /></div>
      <button className="tab wide-only qs-open" onClick={openSearch} title={state.prefs.navMini ? "Search (Ctrl+K)" : undefined} aria-label="Search (Ctrl+K)" aria-keyshortcuts="Control+K Meta+K /"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><span>Search</span><kbd>{navigator.platform?.includes("Mac") ? "⌘K" : "Ctrl K"}</kbd></button>
      <NavGroups page={page} viewer={viewer} />
      <AccountChip />
      <a className="tab wide-only" href="#/help" aria-current={page === "help" ? "page" : undefined} title={state.prefs.navMini ? "Quick guides" : undefined}><Icon name="help" /><span>Guides</span></a>
      <a className="tab wide-only" href="#/settings" aria-current={page === "settings" ? "page" : undefined} title={state.prefs.navMini ? "Settings" : undefined}><Icon name="settings" /><span>Settings</span></a>
      <button className="tab wide-only nav-fold" onClick={() => { document.body.classList.add("nav-anim"); setTimeout(() => document.body.classList.remove("nav-anim"), 300); setPrefs({ navMini: !state.prefs.navMini }); }} aria-label={state.prefs.navMini ? "Expand the sidebar" : "Collapse the sidebar"} title={state.prefs.navMini ? "Expand the sidebar" : "Collapse the sidebar"}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />{state.prefs.navMini ? <path d="m13 10 2 2-2 2" /> : <path d="m16 10-2 2 2 2" />}</svg><span>Collapse</span></button>
    </nav>
    <div className="content">
      <div className="mobilebar"><img className="brandmark" src="brand/mark-white.png" alt="" width="24" height="24" /><b>FloorCall</b><TeamMenu /><button className="qs-mob" onClick={openSearch} aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></svg></button>{user ? <a className={"avatar " + syncDot()} href="#/account" aria-label="Account">{user.email.slice(0, 1).toUpperCase()}</a> : null}</div>
      {showBoard && page !== "live" && <Scoreboard compact={page !== "track" && page !== "practice"} />}
      {t?.archived && page !== "archive" && <div className="banner" role="status" style={{ marginTop: 12 }}><p><b>{t.name} is archived.</b> Everything is here to look back on; it's out of your team list.</p><button className="btn sm" onClick={() => { archiveTeam(t.id, false); }}>Bring it back</button><a className="btn sm ghost" href="#/archive">Archive</a>{!liveTeams().some((x) => !x.archived) && <button className="btn sm ghost" onClick={() => { setPrefs({ teamId: null }); location.hash = "#/home"; }}>Close</button>}</div>}
      {!state.persistent && <div className="banner warn" style={{ marginTop: 12 }}><p>This browser isn't letting FloorCall save. Stats will be lost when you close it. Try a regular (not private) window.</p></div>}
      {ui.previewPlayer && <div className="preview-bar" role="status"><span><b>Players' view.</b> This is what your players and families see when they join {t?.name || "the team"} with a view-only code.</span><button className="btn sm" onClick={() => { setUi({ previewPlayer: false }); go("settings"); }}>Exit preview</button></div>}
      <ErrorBoundary resetKey={page + (route.id || "")}><Suspense fallback={<Wait />}>{t && !viewer && PAID_PAGES[page] && !can(PAID_PAGES[page]!) ? <Paywall f={PAID_PAGES[page]!} /> : body}</Suspense></ErrorBoundary>
    </div>
    {t && <QuickSearch />}
    <Toast />
  </>;
}

const isHere = (page: string, k: string) => page === k || (k === "stats" && page === "player") || (k === "lineup" && page === "formations") || (k === "matchup" && page === "tournament");

/** The sidebar's sections in groups (wide screens), and the phone's short bottom bar with a More sheet. */
function NavGroups({ page, viewer }: { page: string; viewer: boolean }) {
  const allowed = ([k]: [string, string]) => !viewer || !COACH_ONLY.includes(k);
  const mini = !!state.prefs.navMini, [sheet, setSheet] = useState(false);
  const inMore = NAV_GROUPS.find((g) => g.more)!.items.some(([k]) => isHere(page, k));
  const moreOpen = !!state.prefs.navMore || inMore;
  const tab = ([k, l]: [string, string], cls: string) => <a key={cls + k} className={"tab " + cls} href={"#/" + k} title={mini ? l : undefined} aria-current={isHere(page, k) ? "page" : undefined}><Icon name={k} /><span>{l}</span></a>;
  const phoneMore = !PHONE_TABS.includes(page) && page !== "home";
  return <>
    {NAV_GROUPS.map((g) => { const items = g.items.filter(allowed); if (!items.length) return null;
      return <div key={g.h || "main"} className={"nav-group wide-only" + (g.more ? " nav-more" : "")}>
        {g.more ? <button className="nav-gh nav-gh-btn" aria-expanded={moreOpen} onClick={() => setPrefs({ navMore: !state.prefs.navMore })} title={mini ? "More" : undefined}>
            <span>{g.h}</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d={moreOpen ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4"} /></svg></button>
          : g.h ? <div className="nav-gh" aria-hidden="true"><span>{g.h}</span></div> : null}
        {(!g.more || moreOpen) && items.map((it) => tab(it, ""))}
        {g.more && moreOpen && <SitesMenu mini={mini} />}
      </div>; })}
    {PHONE_TABS.map((k) => NAV.find((x) => x[0] === k)!).filter(allowed).map((it) => tab(it, "phone-only"))}
    <button className={"tab phone-only"} aria-haspopup="dialog" aria-expanded={sheet} aria-current={phoneMore ? "page" : undefined} onClick={() => setSheet(true)}>
      <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg><span>More</span></button>
    {sheet && <MoreSheet page={page} allowed={allowed} close={() => setSheet(false)} />}
  </>;
}

/** Everything that isn't on the phone's bottom bar, in the same groups as the sidebar. */
function MoreSheet({ page, allowed, close }: { page: string; allowed: (x: [string, string]) => boolean; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>("a,button")?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const nav = () => close();
    addEventListener("keydown", key); addEventListener("hashchange", nav);
    return () => { removeEventListener("keydown", key); removeEventListener("hashchange", nav); };
  }, []);
  return <div className="more-scrim" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="more-sheet" role="dialog" aria-modal="true" aria-label="More sections" ref={box}>
      <div className="more-head"><b>More</b><button className="btn sm ghost" onClick={close}>Close</button></div>
      {NAV_GROUPS.map((g) => { const items = g.items.filter(([k]) => !PHONE_TABS.includes(k)).filter(allowed); if (!items.length) return null;
        return <div key={g.h || "main"} className="more-group">{g.h && <div className="more-gh">{g.h}</div>}
          <div className="more-grid">{items.map(([k, l]) => <a key={k} href={"#/" + k} aria-current={isHere(page, k) ? "page" : undefined}><Icon name={k} /><span>{l}</span></a>)}</div></div>; })}
      <div className="more-group"><div className="more-gh">You</div><div className="more-grid">
        <a href="#/account" aria-current={page === "account" ? "page" : undefined}><Icon name="account" /><span>Account</span></a>
        <a href="#/settings" aria-current={page === "settings" ? "page" : undefined}><Icon name="settings" /><span>Settings</span></a>
        <a href="#/help" aria-current={page === "help" ? "page" : undefined}><Icon name="help" /><span>Guides</span></a>
      </div></div>
    </div>
  </div>;
}
