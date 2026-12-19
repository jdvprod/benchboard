/** Everything FloorCall saves. Each record belongs to a team, so one coach can run many teams. */
import type { MatchEvent } from "../sports/volleyball/engine";

export interface TeamSettings {
  /** What the Track screen asks for: every stat (default), the basic box score, or only who won each point. */
  trackMode?: "full" | "basic" | "points";
  /** Share season totals (team rates only, anonymously) to see benchmarks against teams at the same level. */
  bench?: boolean;
  /** Hours families wait after a match before talking with a coach about playing time or decisions (0 or unset = no rule). Shown on Live. */
  waitRule?: number;
  /** Workload card on the Practice page (default on). */
  noWorkload?: boolean;
  /** Weeks the coach marked as hard on purpose (the Monday of each week). */
  hardWeeks?: string[];
  subLimit: number;        // subs allowed per set (0 = no limit)
  bestOf: number;          // default match format (2 = two sets, pool play)
  scoring?: string;        // default scoring: "25", "25c27", "21", "21c23"
  askLoc: boolean;         // ask where the ball landed
  askLocDigs: boolean;     // also ask after digs
  /** Where-it-landed, chosen per kind of play (newer than askLoc / askLocDigs, which stay as the fallback). */
  locAsk?: Partial<Record<LocKind, string>>;
  askOpp: boolean;         // ask for their jersey number
  /** after our attacks, offer the set type and blockers (off unless turned on) */
  askAtk?: boolean;
  /** swipe a court player up for an attack attempt, down for a dig (off unless turned on) */
  swipe?: boolean;
  hideZones: boolean;      // hide zone numbers on drawing boards
  /** drawing boards shown to the team on FloorCall Live (read only) */
  sharedBoards?: ("hit" | "serve" | "def")[];
  /** formations shown to the team on FloorCall Live (numbers and positions, no names) */
  shareForm?: boolean;
}
/** Kinds of play that can ask "where did the ball land?", the choices for each, and what the old on/off switch meant. */
export type LocKind = "kill" | "attempt" | "serve" | "pass" | "dig" | "theirKill" | "theirAce";
export const LOC_KINDS: { kind: LocKind; title: string; sub: string; codes: string[]; choices: [string, string][] }[] = [
  { kind: "kill", title: "Our kills", sub: "Where our kills land on their side.", codes: ["K", "KT"], choices: [["all", "Ask"], ["off", "Don't ask"]] },
  { kind: "attempt", title: "Our attacks kept in play", sub: "Where they dug or covered our swings.", codes: ["TA"], choices: [["all", "Ask"], ["off", "Don't ask"]] },
  { kind: "serve", title: "Our serves", sub: "Where our serves land.", codes: ["SA", "SI"], choices: [["all", "Ask after aces and serves in"], ["aces", "Aces only"], ["off", "Don't ask"]] },
  { kind: "pass", title: "Our passes", sub: "Where their serves come to us.", codes: ["P3", "P2", "P1", "P0"], choices: [["all", "Ask after every pass"], ["bad", "Only 1s and 0s"], ["off", "Don't ask"]] },
  { kind: "dig", title: "Our digs", sub: "Where we dig their attacks.", codes: ["D"], choices: [["all", "Ask"], ["off", "Don't ask"]] },
  { kind: "theirKill", title: "Their kills", sub: "Where their hitters score on us.", codes: ["OK"], choices: [["all", "Ask"], ["off", "Don't ask"]] },
  { kind: "theirAce", title: "Their aces", sub: "Where their aces land.", codes: ["OA"], choices: [["all", "Ask"], ["off", "Don't ask"]] },
];
/** The choice for one kind, falling back to the old switches. */
export function locChoice(s: TeamSettings, kind: LocKind): string {
  const v = s.locAsk?.[kind]; if (v) return v;
  if (!s.askLoc) return "off";
  return kind === "dig" ? (s.askLocDigs ? "all" : "off") : "all";
}
/** Should this play ask where it landed? */
export function asksLoc(s: TeamSettings, code: string): boolean {
  const k = LOC_KINDS.find((x) => x.codes.includes(code)); if (!k) return false;
  const v = locChoice(s, k.kind);
  return v === "all" || (v === "aces" && code === "SA") || (v === "bad" && (code === "P1" || code === "P0"));
}
export const DEFAULT_SETTINGS: TeamSettings = { subLimit: 15, bestOf: 5, askLoc: true, askLocDigs: false, askOpp: true, hideZones: false };

export interface Lineup { lu: string[]; lib: string | null; libSrv: string | null; lib2?: string | null }

export interface Team {
  id: string;
  name: string;
  /** retired (last year's club team): kept with all its stats, but out of the team list (in the Archive) */
  archived?: number | null;
  level: string;           // e.g. "Varsity", "JV", "16U Club"
  /** Girls', boys' or coed team: groups teams in the switcher and picks drills meant for them. */
  gender?: Gender;
  /** Set by the billing function once a team pays (see BILLING in src/app/flags.ts). */
  /** @deprecated plans live on the server (src/app/billing.ts); ignored */ plan?: "team" | "club"; paidUntil?: string;
  color: string;           // primary team color (hex)
  /** Where the team practices and plays home matches (an address or a gym name); the calendar's default location. */
  gym?: string;
  createdAt: number;
  activeSeasonId: string | null;
  currentMatchId: string | null;
  settings: TeamSettings;
  defLineup: Lineup | null;
  /** The coach confirmed they have permission (school, club, families) to record these players. */
  rosterConsent?: { at: number; by: string; version: string } | null;
  scrimSplit?: { aName: string; bName: string; a: string[]; b: string[]; out: string[]; to: number; games: number } | null;
  luAdvice?: { lineup: string[]; libero: string | null; summary: string; reasons: string[]; serveReceive: string[]; at: number } | null;
  sample?: boolean;
  /** Plays the coach drew and saved in the Court playbook. */
  plays?: import("../sports/volleyball/playbook").Play[];
  /** Practice challenges: a drill score per player per day, for leaderboards and personal bests. */
  challenges?: Challenge[];
  /** Where players stand in each rotation (serve receive, serving, base defense). */
  formations?: import("../sports/volleyball/formations").Formations | null;
  /** Substitutions planned by rotation, e.g. a DS in for the opposite in rotation 4. */
  subPlan?: { id: string; rot: number; out: string; in: string }[];
  /** Getting-started checklist dismissed. */
  setupDone?: boolean;
  /** getting-started steps the app can't see for itself: when each was done (ms) */
  onboard?: { shared?: number; form?: number; linked?: number };
  /** end-of-season notes to each player, by season id then player id */
  wrapNotes?: Record<string, Record<string, string>>;
  /** An invite code has been made for this team (Home's "Get set up" list). */
  invited?: boolean;
  /** Player fees ledger (src/features/club/fees.ts). Coaches only; never published. */
  fees?: import("../features/club/fees").Fees | null;
  /** Season targets the team is chasing, shown on Home. */
  targets?: Partial<Record<"hitting" | "sideOut" | "pointScoring" | "passAvg" | "serveIn" | "firstBallSO", number>>;
  /** Upcoming matches. */
  schedule?: ScheduleItem[];
  /** The team's own calendar events: team dinner, picture day, film session (Calendar tab). */
  events?: TeamEvent[];
  /** Tournament days: games with times and courts, pool, bracket path. */
  tournaments?: import("../tournament/model").Tournament[];
  /** A stream overlay link is in use: every live match gets a gamecast link automatically so the overlay updates fast. */
  streamOverlay?: boolean;
  /** Team logo (https, or data: until uploaded). */
  logo?: string;
  /** Where the team plays (from its Wikipedia article, e.g. "California"): narrows opponent logo searches. */
  region?: string;
  formationPresets?: { id: string; name: string; f: import("../sports/volleyball/formations").Formations }[];
}

export interface Season { id: string; teamId: string; name: string; createdAt: number; /** finished: kept, but out of the season pickers (in the Archive) */ archived?: number | null }

export type GoalMetric = "hitting" | "passAvg" | "serveIn" | "killsPerSet" | "digsPerSet" | "acesPerSet" | "blocksPerSet" | "assistsPerSet" | "perfectPass" | "serveEff";
export interface Goal { id: string; metric: GoalMetric; target: number; note?: string }

/** One rep from the motion lab: technique (skill) or movement ("move"). Jump in meters, distance in meters, speed in m/s. */
export interface MotionRep { id: string; at: string; skill: string; /** jump tests: cmj, drop or tuck */ test?: string; score: number | null; jump: number | null; m: Record<string, number | null>; dist?: number; top?: number; jumps?: number }

export interface Player {
  id: string; teamId: string;
  num: string; first: string; last: string; pos: string;
  grad: number | null;     // graduation year (recruiting)
  height: string;          // e.g. 5'10"
  /** Jump serves, so her serves count toward jumps. */
  jumpServe?: boolean;
  /** Motion lab reps: the numbers only (the video stays on the device). Newest first, at most 60. */
  motion?: MotionRep[];
  active: boolean;
  goals: Goal[];
  notes: string;
  /** The family asked to keep this player off public pages: gamecasts and the season page show only the jersey number, and share graphics leave them out. */
  hidePublic?: boolean;
  /** Head shot: an uploaded picture (https) or, before the team syncs, a small picture kept on this device (data:). */
  photo?: string;
  /** Recruiting profile (shared only when the coach downloads the sheet). */
  profile?: RecruitProfile;
  /** Skill evaluations from the coaches, newest first. */
  evals?: Evaluation[];
}
export interface Challenge { id: string; name: string; unit: string; better: "high" | "low"; entries: { p: string; v: number; d: string }[]; done?: boolean }
/** One evaluation: each skill 1–5, what's going well, what to work on. Sent to the player and family as a note. */
export interface Evaluation { id: string; date: string; r: Record<string, number>; good: string; work: string; by?: string; sent?: string }
export interface RecruitProfile extends Partial<Record<import("../recruit/physical").PhysKey, string>> { clipsOff?: boolean; /** Shown to verified college staff in FloorCall Recruit search (needs consent too). */ listed?: boolean; consentAt?: number; consentBy?: string; sharedUrl?: string; club?: string; gpa?: string; email?: string; phone?: string; reach?: string; approach?: string; block?: string; hand?: string; video?: string; about?: string; coachContact?: string }

export type MatchKind = "match" | "scrimmage" | "drills";
export interface ScrimSetup { a: { name: string; ids: string[] }; b: { name: string; ids: string[] }; to: number }

export interface Match {
  id: string; teamId: string; seasonId: string | null;
  kind: MatchKind;
  opp: string;             // opponent name, or session name for practice
  date: string;            // YYYY-MM-DD
  /** where it was played (from the schedule) */
  place?: string;
  bestOf: number;
  /** Scoring: points per set (default 25), optional cap. */
  setTo?: number; cap?: number | null;
  status: "live" | "done";
  site: "home" | "away" | "neutral" | "";
  event: string;           // tournament / league name
  notes: string;
  oppPlayers: string[];
  /** Their roster for this match (copied from the opponent): jersey number → optional name and position. Shows on Live. */
  oppRoster?: OppRoster;
  scrim: ScrimSetup | null;
  filmStart: number | null;
  /** Match video link and how many seconds into it the tracking clock starts. */
  video?: string; videoOffset?: number;
  nextLu: Lineup | null;
  report: string; reportAt: number | null;
  planId: string | null;
  createdAt: number;
  sample?: boolean;
  /** Brought in from another app's file: stats-only plays and final set scores, no rally detail. */
  imported?: { source: string; file: string; at: number; season?: boolean };
  /** Part of a tournament day (Team.tournaments). */
  tournamentId?: string;
  /** Families were told this match started / finished (FloorCall Live notifications). */
  notified?: { start?: boolean; final?: boolean; /** sets already announced */ sets?: number };
  /** The opponent's logo when the match was played (copied from Opponent.logo so public pages can show it). */
  oppLogo?: string;
  /** Statted from game film in Film Room (not live): never the current match, no family notifications. */
  film?: boolean;
  /** Film sessions built in Film Room for the team (src/film/session.ts). */
  sessions?: import("../film/session").FilmSession[];
  /** Film Room's AI stats: the court's corners in the video (pixels; near left, near right, far right, far left) and our side in set 1. */
  autoCourt?: { corners: [number, number][]; us: "near" | "far" };
  /** What the film reader saw: every touch (seconds into the video), its skill, whose side, which rally, and the player once named. */
  touches?: { t: number; s: "serve" | "receive" | "set" | "attack" | "block" | "dig" | "over"; h: "us" | "them" | null; r: number; p?: string; /** won the point: a kill, ace or stuff block */ w?: true; /** where the player stood, on the app's court */ c?: [number, number]; /** set number */ n?: number; /** ball speed off the hand, m/s: [best, low, high] */ v?: [number, number, number]; /** the film reader's track (one player in one rally) */ k?: number }[];
  /** How much court each named player covered on film (src/film/auto/moves.ts), by player id. */
  moves?: Record<string, { d: number; sec: number; top: number; rallies: number; heat: number[] }>;
  /** Rallies found from the referee's whistle, seconds into the video. */
  rallies?: { start: number; end: number; h?: number }[];
  /** ball contacts heard in the film's sound (film/contacts.ts), seconds; only those in rallies are kept */
  hits?: number[];
  /** No whistles heard: the loudest crowd moments instead, as clips (src/film/rallies.ts loudMoments). */
  moments?: { start: number; end: number; h?: number }[];
  /** The film breakdown's write-up, when the coach asked the AI for one (src/film/breakdown.ts). */
  review?: { at: number; summary: string; notes: Record<string, string> };
}

/** Events recorded on one device for one match. Several devices can record the same match. */
export interface EventLog { id: string; matchId: string; device: string; events: MatchEvent[];
  /** Who is tracking on this device and their job, so other coaches on the match can see it. */
  by?: string; job?: "all" | "score" | "stats"; groups?: string[]; seen?: number }

export interface PlanItem { id: string; text: string; done?: boolean }
export type OppRoster = Record<string, { name?: string; pos?: string }>;
/** One of the opponent's games, statted from video with a few buttons (their players, by jersey number). */
export interface ScoutEv { id: string; vt: number; n: string; t: "K" | "TA" | "AE" | "SA" | "SE" | "B" | "D" | "E"; /** attacks: the ball before the swing, when the scout marked it */ pass?: "good" | "bad" | "tr" }
export interface OppFilm { id: string; date: string; vs: string; video: string; evs: ScoutEv[]; at: number }
export interface Opponent { logo?: string; logoTried?: number; id: string; teamId: string; name: string; notes: string; scout: string; scoutAt: number | null; plan?: PlanItem[]; roster?: OppRoster; films?: OppFilm[];
  /** scouting reports from DataVolley files of their matches (import/dvwScout.ts), newest first */
  dv?: (import("../import/dvwScout").ScoutReport & { id: string; at: number; file: string })[] }
export interface ScheduleItem { id: string; date: string; time: string; opp: string; site: "home" | "away" | "neutral" | ""; event: string; /** address or gym; home matches default to the team's gym */ place?: string; /** volunteer jobs families can sign up for on FloorCall Live */ jobs?: Job[] }
export interface Job { id: string; name: string; need: number }
export interface TeamEvent { id: string; date: string; time: string; title: string; place: string; note: string }

export const DRILL_CATEGORIES = ["Warm-up", "Serving", "Serve receive", "Setting", "Attacking", "Blocking", "Defense", "Transition", "Game play", "Conditioning", "Team talk"] as const;
export type Gender = "girls" | "boys" | "coed";
export const GENDERS: [Gender, string][] = [["girls", "Girls"], ["boys", "Boys"], ["coed", "Coed"]];
/** College, pro and adult teams are women's and men's teams, not girls' and boys'. */
export const isAdultLevel = (level?: string) => /college|ncaa|naia|juco|univ|pro|adult|rec\b|open|semi|national|league|masters/i.test(level || "") && !/\b1[0-8]u\b/i.test(level || "");
export const gendersFor = (level?: string): [Gender, string][] => (isAdultLevel(level) ? [["girls", "Women"], ["boys", "Men"], ["coed", "Coed"]] : GENDERS);
export const genderQuestion = (level?: string) => (isAdultLevel(level) ? "Women or men" : "Girls or boys");
/** A drill meant for girls' or boys' teams only (no value: for everyone). */
export interface Drill { id: string; teamId: string; name: string; category: string; minutes: number; description: string; focus: string[]; for?: "girls" | "boys" }
export interface PlanBlock { id: string; title: string; category: string; minutes: number; notes: string; drillId: string | null; done?: boolean }
export interface PracticePlan {
  id: string; teamId: string; seasonId: string | null;
  date: string; title: string; start: string;  // start time, e.g. 15:30
  /** where practice is, when it isn't the team's usual gym */
  place?: string;
  blocks: PlanBlock[]; notes: string; status: "planned" | "done"; createdAt: number;
  /** Who was at practice: present, late or absent (missing = not taken). */
  attendance?: Record<string, "in" | "late" | "out">;
  /** show the blocks (names and minutes) to the team on FloorCall Live */
  share?: boolean;
}

export interface Board { id: string; teamId: string; name: "hit" | "serve" | "def"; strokes: Stroke[] }
export interface Stroke { tool: "pen" | "arrow" | "dot" | "hl"; color: string; pts: [number, number][] }

export interface Prefs { theme: "light" | "dark"; size: "normal" | "large"; teamId: string | null; /** the last What's new card this device dismissed */ seenNews?: string; focus?: boolean; quick?: boolean; labsFocus?: boolean; offline?: boolean;
  /** This device's job when several coaches track one match: everything, only the score, or chosen stats that don't change the score. */
  job?: "all" | "score" | "stats"; jobGroups?: string[];
  /** The sidebar folded to icons (wide screens). */
  navMini?: boolean;
  /** the sidebar's More group (Live, Beach, Lessons, other sites) is open */
  navMore?: boolean;
  /** hide the AI buttons (reports, suggestions) on this device */
  noAi?: boolean;
  /** the Bench screen on this device: which cards, and this set or the whole match */
  bench?: { cards: string[]; scope: "set" | "match" } }

export const STORES = ["teams", "seasons", "players", "matches", "logs", "opponents", "drills", "plans", "boards", "kv"] as const;
export type StoreName = (typeof STORES)[number];
export interface StoreTypes {
  teams: Team; seasons: Season; players: Player; matches: Match; logs: EventLog; opponents: Opponent;
  drills: Drill; plans: PracticePlan; boards: Board; kv: { id: string; value: any };
}
