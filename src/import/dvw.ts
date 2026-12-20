/** DataVolley (.dvw) scouting files, the format college and pro staffs use (DataVolley, VolleyStation, Click&Scout all
 * write it). A .dvw is text in sections: [3TEAMS], [3PLAYERS-H] / [3PLAYERS-V], [3SET] and [3SCOUT], the play-by-play,
 * one code per line. A scout line is the code, then ;-separated fields, of which these matter here:
 *   8 time of day (HH.MM.SS) · 9 set number · 12 video file · 13 video time (seconds) · 15–20 home p1–p6 · 21–26 visiting p1–p6
 * Codes: "*" home or "a" visiting, then two-digit jersey number, skill (S serve, R reception, A attack, B block, D dig,
 * E set, F free ball), type, evaluation (# = + ! - /), then attack combination, setter call, start and end zones.
 * Automatic codes: "*p12:10" a point to home (score after), "az3" the visiting setter in zone 3, "*c07:12" a sub,
 * "**2set" the end of set 2.
 *
 * Becomes a FloorCall match with every rally: the team you pick is "us" (stats per player, rotations, side-out), the
 * other team's kills, aces and errors are tracked against them by jersey number, and video times come along so the
 * match's film lines up in Film Room. Pure, so it's unit tested. */
import type { MatchEvent } from "../sports/volleyball/engine";

export interface DvPlayer { num: string; last: string; first: string; role: string }
export interface DvPlay { team: "home" | "vis"; num: string; skill: string; type: string; ev: string; /** attack combination or setter call ("X5", "XP", "K1"), when scouted */ combo?: string; /** blockers up on an attack (0–4), when scouted */ blockers?: number; start: number | null; end: number | null; set: number; vt: number | null; clock: string; homeSetter: number | null; visSetter: number | null; line: number }
export type DvLine = { kind: "play"; p: DvPlay } | { kind: "point"; team: "home" | "vis"; home: number; vis: number; set: number; vt: number | null; clock: string }
  | { kind: "setter"; team: "home" | "vis"; zone: number; set: number } | { kind: "endset"; set: number } | { kind: "sub"; team: "home" | "vis"; out: string; in: string; set: number };
export interface Dvw { date: string | null; teams: { home: string; vis: string }; players: { home: DvPlayer[]; vis: DvPlayer[] }; sets: { home: number; vis: number }[]; lines: DvLine[]; video: string | null; warnings: string[] }

const SKILLS = new Set(["S", "R", "A", "B", "D", "E", "F"]);
const num2 = (s: string) => String(+s);

export function parseDvw(text: string): Dvw {
  const raw = text.replace(/^﻿/, "").split(/\r?\n/);
  const sections = new Map<string, string[]>(); let cur = "";
  for (const l of raw) { const m = l.match(/^\[3([A-Z-]+)\]/); if (m) { cur = m[1]; sections.set(cur, []); continue; } if (cur && l.trim()) sections.get(cur)!.push(l); }
  const warnings: string[] = [];
  if (!sections.has("SCOUT")) throw new Error("This isn't a DataVolley file (no [3SCOUT] section).");
  const teamRows = (sections.get("TEAMS") || []).map((l) => l.split(";"));
  const teams = { home: teamRows[0]?.[1]?.trim() || "Home", vis: teamRows[1]?.[1]?.trim() || "Visiting" };
  const players = (k: string): DvPlayer[] => (sections.get(k) || []).map((l) => l.split(";")).filter((f) => /^\d+$/.test((f[1] || "").trim()))
    .map((f) => ({ num: num2(f[1].trim()), last: (f[9] || "").trim(), first: (f[10] || "").trim(), role: (f[13] || "").trim() }));
  const sets = (sections.get("SET") || []).map((l) => l.split(";")).filter((f) => /true/i.test(f[0] || "") || /\d+-\d+/.test(f[4] || ""))
    .map((f) => { const m = (f[4] || "").match(/(\d+)\s*-\s*(\d+)/); return m ? { home: +m[1], vis: +m[2] } : null; }).filter((x): x is { home: number; vis: number } => !!x);
  const mrow = (sections.get("MATCH") || [])[0]?.split(";") || [];
  const date = parseDate(mrow[0] || "");
  const video = (sections.get("VIDEO") || []).map((l) => l.split("=").slice(1).join("=").trim()).find(Boolean) || null;

  const lines: DvLine[] = [];
  (sections.get("SCOUT") || []).forEach((l, i) => {
    const f = l.split(";"), code = (f[0] || "").trim(); if (!code) return;
    const set = +(f[9] || 0) || 1, vt = f[13] && /^\d+(\.\d+)?$/.test(f[13].trim()) ? +f[13] : null, clock = (f[8] || "").trim();
    const team = code[0] === "*" ? "home" : code[0] === "a" ? "vis" : null;
    if (/^\*\*\d+set/i.test(code)) { lines.push({ kind: "endset", set: +code.match(/\d+/)![0] }); return; }
    if (!team) return;
    let m: RegExpMatchArray | null;
    if ((m = code.match(/^[*a]p(\d+):(\d+)/))) { lines.push({ kind: "point", team, home: +m[1], vis: +m[2], set, vt, clock }); return; }
    if ((m = code.match(/^[*a]z(\d)/))) { lines.push({ kind: "setter", team, zone: +m[1], set }); return; }
    if ((m = code.match(/^[*a]c(\d+):(\d+)/))) { lines.push({ kind: "sub", team, out: num2(m[1]), in: num2(m[2]), set }); return; }
    if ((m = code.match(/^[*a](\d\d|\$\$)([SREABDF])([HMQTUNO~]?)([#=+!/-]?)/))) { // "$$": a player the scout didn't name
      const zs = code.slice(9, 10), ze = code.slice(10, 11), combo = code.slice(6, 8), bl = code.slice(13, 14);
      lines.push({ kind: "play", p: { team, num: m[1] === "$$" ? "" : num2(m[1]), skill: m[2], type: m[3] || "", ev: m[4] || "", ...(/^[A-Z0-9]{2}$/.test(combo) ? { combo } : {}), ...(m[2] === "A" && /^[0-4]$/.test(bl) ? { blockers: +bl } : {}), start: /\d/.test(zs) ? +zs : null, end: /\d/.test(ze) ? +ze : null, set, vt, clock, homeSetter: +(f[10] || 0) || null, visSetter: +(f[11] || 0) || null, line: i } });
      return;
    }
    if (/^[*a]\d\d[A-Z]/.test(code) && !SKILLS.has(code[3])) warnings.push(`Line ${i + 1}: skipped "${code}".`);
  });
  return { date, teams, players: { home: players("PLAYERS-H"), vis: players("PLAYERS-V") }, sets, lines, video, warnings };
}

function parseDate(s: string): string | null {
  const t = s.trim(); let m: RegExpMatchArray | null;
  if ((m = t.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  if ((m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) { const a = +m[1], b = +m[2]; const [mo, d] = a > 12 ? [b, a] : [a, b]; return `${m[3]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`; }
  return null;
}

/* ---------- to FloorCall ---------- */
/** DataVolley's nine zones (front row 4 3 2, middle 7 8 9, back 5 6 1) as a spot on the app's court, on our side
 * (y ≥ 9) or theirs (mirrored, y < 9). */
export function zoneSpot(z: number, side: "us" | "them"): [number, number] | null {
  const grid: Record<number, [number, number]> = { 4: [1.5, 10.5], 3: [4.5, 10.5], 2: [7.5, 10.5], 7: [1.5, 13.5], 8: [4.5, 13.5], 9: [7.5, 13.5], 5: [1.5, 16.5], 6: [4.5, 16.5], 1: [7.5, 16.5] };
  const g = grid[z]; if (!g) return null;
  return side === "us" ? g : [9 - g[0], 18 - g[1]];
}

/** Our play's FloorCall code, or null for a touch FloorCall doesn't count. Sets: an assist is a set our hitter kills. */
export function ourCode(p: DvPlay, assist: boolean): string | null {
  const e = p.ev;
  switch (p.skill) {
    case "S": return e === "#" ? "SA" : e === "=" ? "SE" : "SI";
    case "R": return e === "#" ? "P3" : e === "+" || e === "!" ? "P2" : e === "-" || e === "/" ? "P1" : e === "=" ? "P0" : "P2";
    case "A": return e === "#" ? "K" : e === "=" ? "AE" : e === "/" ? "AB" : "TA";
    case "B": return e === "#" ? "BS" : e === "=" ? "BE" : "BT";
    case "D": return e === "=" ? "DE" : "D";
    case "E": return e === "=" ? "BHE" : assist ? "AST" : "SATT";
    default: return null;
  }
}
/** What the other team's play means for us: a point they won (kill, ace, stuff block) or gave (an error). */
export function theirCode(p: DvPlay): string | null {
  const e = p.ev;
  if (p.skill === "S") return e === "#" ? "OA" : e === "=" ? "OE" : null;
  if (p.skill === "A") return e === "#" ? "OK" : e === "=" ? "OE" : null; // their blocked attack is our block, scouted as ours
  if (p.skill === "B") return e === "#" ? "TP" : e === "=" ? "OE" : null;
  if (e === "=" && (p.skill === "R" || p.skill === "D" || p.skill === "E")) return "OE";
  return null;
}
const POINT: Record<string, "us" | "them"> = { K: "us", SA: "us", BS: "us", OE: "us", UP: "us", AE: "them", AB: "them", SE: "them", P0: "them", DE: "them", BE: "them", BHE: "them", OK: "them", OA: "them", TP: "them" };
const LOC = new Set(["SA", "SI", "K", "TA", "AE", "P3", "P2", "P1", "P0", "D", "OK", "OA"]);

export interface Converted { events: Partial<MatchEvent>[]; opp: string; date: string | null; bestOf: number; unknown: string[]; plays: number; rallies: number; hasVideo: boolean }

/** The match as FloorCall events, with `us` the home or visiting team. `pid` finds a roster player by jersey number. */
export function toFloorCall(d: Dvw, us: "home" | "vis", pid: (num: string, p?: DvPlayer) => string | null, base = Date.parse((d.date || "2026-01-01") + "T12:00:00")): Converted {
  const them = us === "home" ? "vis" : "home", out: Partial<MatchEvent>[] = [], unknown = new Set<string>();
  let n = 0, rallies = 0, plays = 0, set = 0, rally: Partial<MatchEvent>[] = [], ended: "us" | "them" | null = null, firstServe = true, lastVt: number | null = null;
  const roster = new Map(d.players[us].map((p) => [p.num, p]));
  const id = () => "dv" + (++n).toString(36);
  const ts = (vt: number | null) => base + (vt != null ? vt * 1000 : n * 4000);
  const lines = d.lines;
  const startSet = (s: number, serve: "us" | "them") => { set = s; out.push({ id: id(), ts: ts(lastVt), t: "NS", serve } as any); };
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i];
    if (L.kind === "endset") { firstServe = true; continue; }
    if (L.kind === "setter") {
      if (L.team !== us) continue;
      if (L.set !== set) continue; // set starts with its serve; the setter's zone is applied at the first serve below
      out.push({ id: id(), ts: ts(lastVt), t: "ROT", v: rotOf(L.zone) } as any); continue;
    }
    if (L.kind === "sub") { if (L.team === us) { const o = pid(L.out, roster.get(L.out)), inn = pid(L.in, roster.get(L.in)); if (o && inn) out.push({ id: id(), ts: ts(lastVt), t: "SUB", out: o, in: inn } as any); } continue; }
    if (L.kind === "point") {
      const w = L.team === us ? "us" : "them";
      if (!ended) rally.push({ id: id(), ts: ts(L.vt ?? lastVt), t: w === "us" ? "UP" : "TP", ...(L.vt != null ? { vt: L.vt } : {}) } as any); // the point came from something not scouted (a net, a call)
      else if (ended !== w) rally.push({ id: id(), ts: ts(L.vt ?? lastVt), t: "ADJ", us: us === "home" ? L.home : L.vis, them: us === "home" ? L.vis : L.home } as any); // the scout and the codes disagree: keep the scout's score
      out.push(...rally); rally = []; ended = null; rallies++; continue;
    }
    const p = L.p; lastVt = p.vt ?? lastVt;
    if (p.skill === "S" && (firstServe || p.set !== set)) {
      firstServe = false;
      startSet(p.set, p.team === us ? "us" : "them");
      const z = us === "home" ? p.homeSetter : p.visSetter; if (z) out.push({ id: id(), ts: ts(p.vt), t: "ROT", v: rotOf(z) } as any);
    }
    if (set === 0 || ended) continue; // before the first serve, or after the point was decided (cover touches)
    let code: string | null, who: string | null = null, op: string | undefined;
    if (p.team === us) {
      const assist = p.skill === "E" && nextAttackKills(lines, i, p.team);
      code = ourCode(p, assist);
      if (code) { who = pid(p.num, roster.get(p.num)); if (!who) unknown.add(p.num); }
    } else { code = theirCode(p); if (code === "OK" || code === "OA" || code === "OE") op = p.num; }
    if (!code) continue;
    const side = code === "SA" || code === "SI" || code === "K" || code === "TA" || code === "AE" ? "them" : "us";
    const spot = LOC.has(code) && p.end ? zoneSpot(p.end, side) : null;
    rally.push({ id: id(), ts: ts(p.vt), t: code, ...(who ? { p: who } : {}), ...(op ? { op } : {}), ...(p.vt != null ? { vt: p.vt } : {}), ...(spot ? { x: spot[0], y: spot[1] } : {}) } as any);
    plays++;
    if (POINT[code]) ended = POINT[code];
  }
  out.push(...rally);
  const sets = d.sets.length || new Set(lines.filter((l) => l.kind === "play").map((l: any) => l.p.set)).size;
  return { events: out, opp: d.teams[them], date: d.date, bestOf: sets > 3 || d.sets.some((s) => s.home + s.vis > 0 && Math.max(s.home, s.vis) === 15) ? 5 : 3, unknown: [...unknown].sort((a, b) => +a - +b), plays, rallies, hasVideo: lines.some((l) => l.kind === "play" && l.p.vt != null) };
}
/** DataVolley names a rotation by the setter's zone (1, then 6, 5, 4, 3, 2 as the team rotates); FloorCall counts
 * rotations from the start: setter in 1 is rotation 1, setter in 6 rotation 2, and so on. */
export const rotOf = (setterZone: number) => ((1 - setterZone + 12) % 6) + 1;
function nextAttackKills(lines: DvLine[], i: number, team: "home" | "vis"): boolean {
  for (let j = i + 1; j < lines.length && j < i + 6; j++) { const L = lines[j]; if (L.kind === "point") return false; if (L.kind !== "play") continue; if (L.p.team !== team) return false; if (L.p.skill === "A") return L.p.ev === "#"; }
  return false;
}
