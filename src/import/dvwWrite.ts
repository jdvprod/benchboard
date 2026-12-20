/** A FloorCall match as a DataVolley (.dvw) scouting file, for staffs on DataVolley or VolleyStation and for college
 * coaches who ask for one. The reverse of dvw.ts: our team is home ("*"), the opponent visiting ("a"); every tracked
 * touch becomes a code line (serve, reception, attack, block, dig, set, freeball), each point a "*p" / "ap" line with
 * the score after it, our setter's zone a "*z" line when the rotation turns, and the film time in field 13 when the
 * match has film. Their kills and aces go in under their jersey numbers. Pure, so it's unit tested. */
import type { LogEntry, Replay } from "../sports/volleyball/engine";

export interface DvwPlayer { num: string; first: string; last: string; pos?: string }
export interface DvwInfo { date: string; opp: string; team: string; coach?: string; video?: string | null }

const p2 = (n: number) => String(n).padStart(2, "0");
const jersey = (n: string) => p2(Math.max(0, Math.min(99, parseInt(n, 10) || 0)));
const ROLE: Record<string, number> = { L: 1, OH: 2, OPP: 3, RS: 3, MB: 4, S: 5 };
/** FloorCall's rotation number to the zone our setter stands in (DataVolley's way of naming rotations) */
export const setterZone = (rot: number) => (8 - rot) % 6 || 6;
const ABBR = (name: string) => (name.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 3) || "TM");

/** our play as a DataVolley skill and evaluation */
function ours(t: string, firstBlock: boolean): string | null {
  switch (t) {
    case "SA": return "SM#"; case "SI": return "SM+"; case "SE": case "SEN": case "SEO": return "SM=";
    case "P3": return "RM#"; case "P2": return "RM+"; case "P1": return "RM-"; case "P0": return "RM=";
    case "K": case "KT": return "AH#"; case "TA": return "AH+"; case "AE": return "AH="; case "AB": return "AH/";
    case "BS": return "BH#"; case "BA": return firstBlock ? "BH#" : "BH+"; case "BT": return "BH+"; case "BE": return "BH=";
    case "D": return "DH+"; case "DE": return "DH="; case "CV": return "DH!";
    case "AST": return "EH#"; case "SATT": return "EH+"; case "BHE": return "EH=";
    case "FBR": return "FH+";
    default: return null;
  }
}
const theirs = (t: string) => (t === "OK" ? "AH#" : t === "OA" ? "SM#" : null);

/** The partner on a two-person block is logged just after the point (sometimes after the next set starts): put it
 * back in its rally, before the block that scored. */
export function inRallyOrder(log: LogEntry[]): LogEntry[] {
  const out: LogEntry[] = [];
  for (const e of log) {
    if (e.kind === "stat" && e.t === "BA" && !e.w) {
      let i = out.length - 1; while (i >= 0 && out[i].kind !== "stat") i--;
      const prev = out[i] as Extract<LogEntry, { kind: "stat" }> | undefined;
      if (prev && prev.t === "BA" && prev.w === "us") { out.splice(i, 0, { ...e, set: prev.set }); continue; }
    }
    out.push(e);
  }
  return out;
}

export function toDvw(info: DvwInfo, R: Replay, who: (id: string) => DvwPlayer | null, vt?: (id: string) => number | null): string {
  const used = new Map<string, DvwPlayer>(), opp = new Set<string>();
  for (const e of R.log) if (e.kind === "stat") { if (e.p) { const p = who(e.p); if (p) used.set(e.p, p); } if (e.op) opp.add(String(+e.op || e.op)); }
  const [y, m, d] = info.date.slice(0, 10).split("-");
  const wonUs = R.sets.filter((s) => s.us > s.them).length, wonThem = R.sets.filter((s) => s.them > s.us).length;
  const at = (set: { rallies: { us?: number; them?: number; w: string }[] }, n: number) => { // the score when either side first reached n
    let us = 0, them = 0; for (const r of set.rallies) { if (r.w === "us") us++; else them++; if (us === n || them === n) return `${us}-${them}`; } return "";
  };
  const out: string[] = [
    "[3DATAVOLLEYSCOUT]", "FILEFORMAT: 2.0", "GENERATOR-PRG: FloorCall", "[3MATCH]", `${m}/${d}/${y};;;;;;;;1;1;Z;0;`,
    "[3TEAMS]", `${ABBR(info.team)};${info.team};${wonUs};${info.coach || ""};;;`, `${ABBR(info.opp)};${info.opp};${wonThem};;;;`,
    "[3MORE]", ";;;;;;", "[3COMMENTS]", "[3SET]",
    ...[0, 1, 2, 3, 4].map((i) => { const s = R.sets[i]; return s ? `True;${at(s, 8)};${at(s, 16)};${at(s, 21)};${s.us}-${s.them};;` : "True;;;;;;"; }),
    "[3PLAYERS-H]",
    ...[...used.values()].sort((a, b) => +a.num - +b.num).map((p, i) => `0;${+p.num || 0};${i + 1};;;;;;${ABBR(info.team)}-${+p.num || 0};${p.last};${p.first};;;${ROLE[p.pos || ""] ?? 0};`),
    "[3PLAYERS-V]",
    ...[...opp].sort((a, b) => +a - +b).map((n, i) => `1;${+n || 0};${i + 1};;;;;;${ABBR(info.opp)}-${+n || 0};#${n};;;;0;`),
    "[3ATTACKCOMBINATION]", "[3SETTERCALL]", "[3WINNINGSYMBOLS]", "[3RESERVE]",
    "[3VIDEO]", ...(info.video ? [`Camera0=${info.video}`] : []),
    "[3SCOUT]",
  ];
  let set = 0, us = 0, them = 0, rot = 0, blocked = false, fresh = true;
  const line = (code: string, e: LogEntry | null) => {
    const t = e ? vt?.(e.id) : null;
    out.push(`${code};;;;;;;;;${set};${rot ? setterZone(rot) : ""};;1;${t != null && Number.isFinite(t) ? Math.round(t) : ""};;;;;;;;;;;;;;`);
  };
  const endSet = () => { if (set) out.push(`**${set}set;;;;;;;;;${set};;;;;;`); };
  for (const e of inRallyOrder(R.log)) {
    if (e.kind === "set" || (e.kind === "stat" && e.set !== set)) {
      if (e.set !== set) { endSet(); set = e.set; us = 0; them = 0; rot = 0; }
      if (e.kind === "set") continue;
    }
    if (e.kind === "rot") { if (e.v !== rot) { rot = e.v; line(`*z${setterZone(rot)}`, null); } continue; }
    if (e.kind !== "stat") continue;
    if (e.rot && e.rot !== rot) { rot = e.rot; line(`*z${setterZone(rot)}`, null); }
    // every rally starts with a serve line (DataVolley starts each set at its first serve); theirs by an unnamed player
    if (fresh && e.sv) {
      const served = e.sv === "us" ? ["SA", "SI", "SE", "SEN", "SEO"].includes(e.t) : e.t === "OA";
      if (!served) line(`${e.sv === "us" ? "*" : "a"}$$SM${e.sv === "them" && e.t === "OE" ? "=" : "+"}`, e);
    }
    fresh = false;
    if (e.p) { const p = used.get(e.p), c = ours(e.t, !blocked); if (p && c) line(`*${jersey(p.num)}${c}`, e); if (e.t === "BA" || e.t === "BS") blocked = true; }
    else { const c = theirs(e.t); if (c && e.op) line(`a${jersey(String(e.op))}${c}`, e); }
    if (e.w) { if (e.w === "us") us++; else them++; line(`${e.w === "us" ? "*" : "a"}p${p2(us)}:${p2(them)}`, e); blocked = false; fresh = true; }
  }
  endSet();
  return out.join("\r\n") + "\r\n";
}
