/** A scouting report from a DataVolley file of an opponent's match (against anyone): how each of their hitters does
 *  off a good or bad pass, by set call (pipe, slide, quick) and against one, two or three blockers, where the ball goes,
 *  who their setter sets in and out of system, their servers and their passers. Pure; Film Room shows it and keeps it on
 *  the opponent. DataVolley grades: # perfect / kill, + positive, ! OK, - negative, / poor (or blocked), = error. */
import type { Dvw, DvPlay, DvPlayer } from "./dvw";

export type Pass = "good" | "ok" | "bad" | "none";
export const PASS_LABEL: Record<Pass, string> = { good: "Off a good pass (# +)", ok: "Off an OK pass (!)", bad: "Off a bad pass (- /)", none: "Transition / free ball" };
/** DataVolley's default attack combinations. Files can define their own; those show by code. */
export const COMBO_NAMES: Record<string, string> = { X5: "Outside, fast", V5: "Outside, high", X6: "Opposite, fast", V6: "Opposite, high", XP: "Pipe", VP: "Pipe, high", X1: "Quick in front", X2: "Quick behind", X7: "Slide", XS: "Slide", X3: "Middle, 3 ball", X4: "Outside, 4 ball" };
export const comboName = (c: string) => COMBO_NAMES[c] || c;
/** Without combination codes: where the attack came from. */
const ZONE_FROM: Record<number, string> = { 4: "Left side (zone 4)", 3: "Middle (zone 3)", 2: "Right side (zone 2)", 1: "Back row right (zone 1)", 6: "Back row middle (zone 6)", 5: "Back row left (zone 5)", 7: "Left side (zone 4)", 8: "Back row middle (zone 6)", 9: "Right side (zone 2)" };

export interface Line { K: number; E: number; TA: number }
const blank = (): Line => ({ K: 0, E: 0, TA: 0 });
export const hitOf = (l: Line) => (l.TA ? (l.K - l.E) / l.TA : null);
const add = (l: Line, ev: string) => { l.TA++; if (ev === "#") l.K++; else if (ev === "=" || ev === "/") l.E++; };

export interface Hitter { num: string; name: string; all: Line; byPass: Record<Pass, Line>; byCombo: Record<string, Line>; byBlock: Record<string, Line>; to: Record<number, number>; kills: { set: number; vt: number | null; combo?: string; pass: Pass }[] }
export interface Server { num: string; name: string; n: number; aces: number; errors: number; to: Record<number, number> }
export interface Passer { num: string; name: string; n: number; pts: number; errors: number }
export interface ScoutReport {
  team: string; vs: string; date: string | null; sets: string; rallies: number;
  hitters: Hitter[]; servers: Server[]; passers: Passer[];
  /** where their first attack after serve receive comes from, off a good pass (in) or not (out) */
  setter: Record<"in" | "out", Record<string, number>>;
  hasCombos: boolean; hasBlockers: boolean;
}

const PASS_PTS: Record<string, number> = { "#": 3, "+": 2.5, "!": 2, "-": 1, "/": 0.5, "=": 0 };
const passOf = (ev: string | null): Pass => (ev == null ? "none" : ev === "#" || ev === "+" ? "good" : ev === "!" ? "ok" : "bad");

/** `side`: which team in the file is the one being scouted. */
export function scoutReport(d: Dvw, side: "home" | "vis"): ScoutReport {
  const roster: DvPlayer[] = d.players[side], nm = (n: string) => { const p = roster.find((r) => r.num === n); return p ? [p.first, p.last].filter(Boolean).join(" ") : ""; };
  const H = new Map<string, Hitter>(), S = new Map<string, Server>(), P = new Map<string, Passer>();
  const setter = { in: {} as Record<string, number>, out: {} as Record<string, number> };
  let rallies = 0, hasCombos = false, hasBlockers = false;
  // within a rally, the last pass grade on their side of the net before each of their attacks
  let lastPass: string | null = null, firstAttack = true;
  for (const ln of d.lines) {
    if (ln.kind === "point") { rallies++; lastPass = null; firstAttack = true; continue; }
    if (ln.kind !== "play") continue;
    const p: DvPlay = ln.p;
    if (p.skill === "S") { lastPass = null; firstAttack = true; }
    if (p.team !== side) { if (p.skill === "A") { lastPass = null; firstAttack = false; } continue; }
    if (p.skill === "S") {
      const s = S.get(p.num) || { num: p.num, name: nm(p.num), n: 0, aces: 0, errors: 0, to: {} }; S.set(p.num, s);
      s.n++; if (p.ev === "#") s.aces++; if (p.ev === "=") s.errors++; if (p.end) s.to[p.end] = (s.to[p.end] || 0) + 1;
    } else if (p.skill === "R") {
      const r = P.get(p.num) || { num: p.num, name: nm(p.num), n: 0, pts: 0, errors: 0 }; P.set(p.num, r);
      r.n++; r.pts += PASS_PTS[p.ev] ?? 2; if (p.ev === "=") r.errors++;
      lastPass = p.ev || "!";
    } else if (p.skill === "D" || p.skill === "F") { lastPass = null; firstAttack = false;
    } else if (p.skill === "A") {
      const h = H.get(p.num) || { num: p.num, name: nm(p.num), all: blank(), byPass: { good: blank(), ok: blank(), bad: blank(), none: blank() }, byCombo: {}, byBlock: {}, to: {}, kills: [] }; H.set(p.num, h);
      const pass = firstAttack ? passOf(lastPass) : "none";
      add(h.all, p.ev); add(h.byPass[pass], p.ev);
      if (p.combo) { hasCombos = true; add(h.byCombo[p.combo] ||= blank(), p.ev); }
      if (p.blockers != null) { hasBlockers = true; const b = p.blockers >= 3 ? "3+" : String(p.blockers); add(h.byBlock[b] ||= blank(), p.ev); }
      if (p.end) h.to[p.end] = (h.to[p.end] || 0) + 1;
      // where the setter went off serve receive: the attack's combination, or the zone it came from
      const where = p.combo || (p.start ? ZONE_FROM[p.start] : null);
      if (firstAttack && lastPass != null && where) { const k = passOf(lastPass) === "good" ? "in" : "out"; setter[k][where] = (setter[k][where] || 0) + 1; }
      if (p.ev === "#") h.kills.push({ set: p.set, vt: p.vt, combo: p.combo, pass });
      firstAttack = false; lastPass = null;
    }
  }
  const won = d.sets.map((x) => (side === "home" ? `${x.home}–${x.vis}` : `${x.vis}–${x.home}`)).join(", ");
  return {
    team: side === "home" ? d.teams.home : d.teams.vis, vs: side === "home" ? d.teams.vis : d.teams.home, date: d.date, sets: won, rallies,
    hitters: [...H.values()].sort((a, b) => b.all.TA - a.all.TA), servers: [...S.values()].sort((a, b) => b.n - a.n), passers: [...P.values()].sort((a, b) => b.n - a.n),
    setter, hasCombos, hasBlockers,
  };
}

/** The two or three things to tell the team about this opponent. */
export function scoutKeys(r: ScoutReport): string[] {
  const out: string[] = [], pct = (v: number | null) => (v == null ? "–" : (v < 0 ? "−" : "") + Math.abs(v).toFixed(3).replace(/^0/, ""));
  const who = (h: { num: string; name: string }) => `#${h.num}${h.name ? " " + h.name.split(" ")[0] : ""}`;
  const top = r.hitters.filter((h) => h.all.TA >= 8).sort((a, b) => b.all.K - a.all.K)[0];
  if (top) {
    const z = Object.entries(top.to).sort((a, b) => b[1] - a[1])[0];
    out.push(`${who(top)} is their go-to: ${top.all.K} kills on ${top.all.TA} swings (${pct(hitOf(top.all))})${z ? `, most often to zone ${z[0]}` : ""}.`);
    const g = top.byPass.good, b = top.byPass.bad;
    if (g.TA >= 4 && b.TA >= 3 && (hitOf(g)! - hitOf(b)!) >= 0.2) out.push(`${who(top)} drops from ${pct(hitOf(g))} off a good pass to ${pct(hitOf(b))} off a bad one: serve tough at their passers.`);
  }
  const weak = r.passers.filter((p) => p.n >= 6).map((p) => ({ p, avg: p.pts / p.n })).sort((a, b) => a.avg - b.avg)[0];
  if (weak && weak.avg < 1.9) out.push(`Serve ${who(weak.p)}: ${weak.avg.toFixed(1)} passing on ${weak.p.n} serves.`);
  const outSys = Object.entries(r.setter.out).sort((a, b) => b[1] - a[1])[0], totOut = Object.values(r.setter.out).reduce((a, b) => a + b, 0);
  if (outSys && totOut >= 5 && outSys[1] / totOut >= 0.5) out.push(`Out of system, their setter goes ${comboName(outSys[0]).toLowerCase()} ${Math.round((outSys[1] / totOut) * 100)}% of the time.`);
  return out;
}
