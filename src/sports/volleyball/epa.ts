/** Points added (expected points, EPA): what each touch did to the chance of winning the rally, for every touch and
 * not only the ones that end a rally. A perfect pass moves the rally from "they served, we have to pass" to "we have a
 * perfect pass", which this team wins more often; that difference is the pass's value. A dig turns a rally that was
 * about to be lost into one this team goes on to win some share of the time. Summed per player and skill, it says who
 * actually moves points, in points.
 *
 * Every chance comes from the selection's own rallies (how often this team wins after a 3 pass, after a dig, after
 * swinging and keeping it in play), pulled toward typical club and high school numbers until there are enough rallies
 * to stand on their own. Pure and unit tested. */
import type { LogEntry } from "./engine";

type Stat = Extract<LogEntry, { kind: "stat" }>;
export type EpaSkill = "serve" | "pass" | "attack" | "block" | "dig" | "other";
export interface EpaLine { serve: number; pass: number; attack: number; block: number; dig: number; other: number; total: number; touches: number }
export interface EpaRates { srv: number; srvIn: number; recvIn: number; pass: Record<"P3" | "P2" | "P1", number>; att: number; attIn: number; def: number; dig: number }
export interface Epa { rates: EpaRates; by: Map<string, EpaLine>; touch: Map<string, { v: number; skill: EpaSkill }>; team: EpaLine; rallies: number }

/** typical rates, and how many rallies of evidence each is worth */
export const PRIOR = { srv: 0.42, srvIn: 0.36, pass: { P3: 0.68, P2: 0.58, P1: 0.42 }, att: 0.5, attIn: 0.45, def: 0.35, dig: 0.42, k: 12 };
const SKILL: Record<string, EpaSkill> = { SA: "serve", SI: "serve", SE: "serve", SEN: "serve", SEO: "serve", P3: "pass", P2: "pass", P1: "pass", P0: "pass",
  K: "attack", KT: "attack", TA: "attack", AE: "attack", AB: "attack", BS: "block", BA: "block", BE: "block", D: "dig", DE: "dig", BHE: "other", CE: "other", EE: "other", PE: "other", OVP: "other" };
const blank = (): EpaLine => ({ serve: 0, pass: 0, attack: 0, block: 0, dig: 0, other: 0, total: 0, touches: 0 });
const shrink = (won: number, n: number, prior: number) => (won + prior * PRIOR.k) / (n + PRIOR.k);

/** splits a match log into rallies: the stat entries up to and including the one that gave the point */
export function rallies(log: LogEntry[]): { plays: Stat[]; w: "us" | "them" }[] {
  const out: { plays: Stat[]; w: "us" | "them" }[] = []; let cur: Stat[] = [];
  for (const e of log) {
    if (e.kind === "set") { cur = []; continue; }
    if (e.kind !== "stat") continue;
    // the partner on a two-person block is logged just after the point: it belongs to that rally
    const last = out[out.length - 1];
    if (e.t === "BA" && !e.w && !cur.length && last && last.w === "us" && last.plays[last.plays.length - 1]?.t === "BA") { last.plays.push(e); continue; }
    cur.push(e);
    if (e.w) { out.push({ plays: cur, w: e.w }); cur = []; }
  }
  return out;
}

export function pointsAdded(logs: LogEntry[][]): Epa {
  const rs = logs.flatMap(rallies);
  // how often this team wins the rally from each moment, counted once per rally
  const seen = (code: string | string[]) => { const cs = Array.isArray(code) ? code : [code]; let n = 0, w = 0; for (const r of rs) if (r.plays.some((p) => cs.includes(p.t) && p.p)) { n++; if (r.w === "us") w++; } return { n, w }; };
  const cnt = (code: string[]) => rs.reduce((a, r) => a + r.plays.filter((p) => code.includes(p.t) && (p.p || code.includes("OK"))).length, 0);
  const si = seen("SI"), atkIn = seen("TA"), dg = seen("D");
  const srvIn = shrink(si.w, si.n, PRIOR.srvIn), attIn = shrink(atkIn.w, atkIn.n, PRIOR.attIn), dig = shrink(dg.w, dg.n, PRIOR.dig);
  const pass = { P3: 0, P2: 0, P1: 0 } as EpaRates["pass"];
  for (const g of ["P3", "P2", "P1"] as const) { const s = seen(g); pass[g] = shrink(s.w, s.n, PRIOR.pass[g]); }
  // the chance before each kind of touch, from what usually follows it (so the values on each moment add up)
  const nSA = cnt(["SA"]), nSE = cnt(["SE", "SEN", "SEO"]), nSI = cnt(["SI"]);
  const srv = (nSA + nSI * srvIn + PRIOR.srv * PRIOR.k) / (nSA + nSI + nSE + PRIOR.k);
  const nP = { P3: cnt(["P3"]), P2: cnt(["P2"]), P1: cnt(["P1"]), P0: cnt(["P0"]) };
  const nPass = nP.P3 + nP.P2 + nP.P1 + nP.P0;
  const recvIn = nPass ? (nP.P3 * pass.P3 + nP.P2 * pass.P2 + nP.P1 * pass.P1) / nPass : (PRIOR.pass.P3 + PRIOR.pass.P2 + PRIOR.pass.P1) / 3;
  const nK = cnt(["K", "KT"]), nAE = cnt(["AE", "AB"]), nTA = cnt(["TA"]);
  const att = (nK + nTA * attIn + PRIOR.att * PRIOR.k) / (nK + nAE + nTA + PRIOR.k);
  // facing their attack: our digs keep it alive, blocks win it, their kills and our dig errors lose it
  const nD = cnt(["D"]), nDE = cnt(["DE"]), nOK = cnt(["OK"]), nBS = cnt(["BS"]), nBA = cnt(["BA"]);
  const blkPts = nBS + nBA / 2, face = nD + nDE + nOK + blkPts;
  const def = (nD * dig + blkPts + PRIOR.def * PRIOR.k) / (face + PRIOR.k);
  const rates: EpaRates = { srv, srvIn, recvIn, pass, att, attIn, def, dig };
  const value = (p: Stat): number | null => {
    switch (p.t) {
      case "SA": return 1 - srv; case "SI": return srvIn - srv; case "SE": case "SEN": case "SEO": return -srv;
      case "P3": case "P2": case "P1": return pass[p.t] - recvIn; case "P0": return -recvIn;
      case "K": case "KT": return 1 - att; case "TA": return attIn - att; case "AE": case "AB": return -att;
      case "BS": return 1 - def; case "BA": return (1 - def) / 2; case "BE": return -def;
      case "D": return dig - def; case "DE": return -def;
      case "BHE": return -att; case "CE": case "EE": case "PE": return -0.5; case "OVP": return -0.15;
      default: return null;
    }
  };
  const by = new Map<string, EpaLine>(), touch = new Map<string, { v: number; skill: EpaSkill }>(), team = blank();
  for (const r of rs) for (const p of r.plays) {
    if (!p.p) continue; const v = value(p); if (v == null) continue;
    const sk = SKILL[p.t] || "other", line = by.get(p.p) || blank();
    line[sk] += v; line.total += v; line.touches++; by.set(p.p, line);
    team[sk] += v; team.total += v; team.touches++;
    touch.set(p.id, { v, skill: sk });
  }
  return { rates, by, touch, team, rallies: rs.length };
}

/** "+1.4" / "−0.3" */
export const fmtPts = (v: number) => { const x = Math.round(v * 10) / 10; return x === 0 ? "0.0" : `${x > 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}`; };
