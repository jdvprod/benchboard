/** Clip search in plain words: "all solo blocks", "kills to area 1", "Maya's digs in set 2", "aces in rotation 3",
 * "kills off perfect passes", "their kills from #7", "clutch points". Turns the words into a filter over the match log.
 * Pure and unit tested; the AI can fill the same shape when the words aren't understood. */
import type { LogEntry } from "../sports/volleyball/engine";

export type QSide = "us" | "them";
export interface ClipQuery {
  codes: string[] | null; // play codes; null = any play
  players: string[]; // player ids
  opp: string[]; // their jersey numbers
  zones: number[]; // where the ball went (1–6)
  sets: number[];
  rots: number[];
  won?: QSide; // the play ended the rally for this side
  serving?: QSide; // who was serving when the play happened
  ctx?: string[]; // attack context: P3 P2 P1 DIG FREE OTH
  clutch?: boolean; // either team at 20 or more (15 in a fifth set)
  tags?: boolean; // film tags / notes
  note?: string; // tag text to look for
  pointsOnly?: boolean; // only plays that ended a rally
  ids?: string[]; // exactly these plays (a run of points, or plays the AI picked)
  at?: string[]; // attack details: set type (go high back pipe slide quick dump)
  bl?: number[]; // blockers up (0-3)
  sh?: "hard" | "off"; // hard swing or off-speed
  row?: 0 | 1; // swung from the back row (0) or front row (1)
}
export interface QueryPlayer { id: string; first: string; last: string; num: string }
export interface Parsed { q: ClipQuery; chips: string[]; empty: boolean }

const BLOCKS = ["BS", "BA", "BT", "BE"], ATT = ["K", "KT", "AE", "AB", "TA"], SRV = ["SA", "SI", "SEN", "SEO", "SE"], PASS = ["P3", "P2", "P1", "P0"];
const OUR_ERR = ["AE", "AB", "SEN", "SEO", "SE", "BE", "BHE", "P0", "DE", "CE", "EE", "PE"];
/** Longest phrases first; each is a regex on the cleaned text, with the codes and how to show it. */
const PLAYS: [RegExp, string[], string][] = [
  [/\btheir kills?\b|\bopponent kills?\b|\bkills? against us\b/, ["OK"], "Their kills"],
  [/\btheir aces?\b|\bopponent aces?\b|\baces? against us\b/, ["OA"], "Their aces"],
  [/\btheir errors?\b|\bopponent errors?\b|\bfree points?\b/, ["OE"], "Their errors"],
  [/\b(kills? )?off the block\b|\btools?\b|\btooled\b|\bwipes?\b/, ["KT"], "Kills off the block"],
  [/\b(block )?covers?\b|\bcovered\b|\bcovering\b/, ["CV"], "Block covers"],
  [/\bsolo blocks?\b|\bstuff blocks? solo\b/, ["BS"], "Solo blocks"],
  [/\bblock touch(es)?\b|\btouch(es)? (on|at) the block\b|\bsoft blocks?\b|\bdeflections?\b/, ["BT"], "Block touches"],
  [/\bblock assists?\b|\bassisted blocks?\b|\bjoint blocks?\b/, ["BA"], "Block assists"],
  [/\b(block|net) errors?\b|\bnet violations?\b|\bin the net\b/, ["BE"], "Block / net errors"],
  [/\bblocking reps?\b|\bblocking touches\b|\bblocks?\b|\bblocking\b|\bstuffs?\b|\broofs?\b/, BLOCKS, "Blocks"],
  [/\b(attack|hitting|hit|swing) errors?\b|\bhitting mistakes?\b/, ["AE", "AB"], "Attack errors"],
  [/\bgot blocked\b|\bwere blocked\b|\bblocked (attacks?|balls?|swings?)\b|\bbeen blocked\b/, ["AB"], "Blocked attacks"],
  [/\bkills?\b|\bput ?aways?\b|\bterminations?\b/, ["K", "KT"], "Kills"],
  [/\battacks?\b|\bswings?\b|\bhits\b|\bhitting\b|\battempts?\b|\bspikes?\b/, ATT, "Attacks"],
  [/\bserve errors?\b|\bmissed serves?\b|\bserving errors?\b/, ["SEN", "SEO", "SE"], "Serve errors"],
  [/\baces?\b/, ["SA"], "Aces"],
  [/\bperfect pass(es)?\b|\b3 pass(es)?\b|\bthree pass(es)?\b|\bperfect receptions?\b/, ["P3"], "Perfect passes"],
  [/\b2 pass(es)?\b|\btwo pass(es)?\b|\bgood pass(es)?\b/, ["P2"], "2 passes"],
  [/\b1 pass(es)?\b|\bone pass(es)?\b|\bbad pass(es)?\b|\bpoor pass(es)?\b/, ["P1"], "1 passes"],
  [/\bshanks?\b|\bshanked\b|\b0 pass(es)?\b|\bzero pass(es)?\b|\bgot aced\b|\bpassing errors?\b/, ["P0"], "Shanked passes"],
  [/\bserve receive\b|\bpass(es|ing)?\b|\breceptions?\b|\bserve receptions?\b/, PASS, "Passes"],
  [/\bserves?\b|\bserving\b/, SRV, "Serves"],
  [/\bdig errors?\b|\bmissed digs?\b/, ["DE"], "Dig errors"],
  [/\bdigs?\b|\bdigging\b|\bdefen[cs]e\b|\bups\b/, ["D", "CV"], "Digs"],
  [/\bsetting errors?\b|\bball handling( errors?)?\b|\bdoubles?\b|\blifts?\b/, ["BHE"], "Setting errors"],
  [/\bassists?\b|\bsets\b|\bsetting\b|\bsetter\b/, ["AST", "SATT"], "Sets"],
  [/\bfree ?balls?\b/, ["FBR"], "Free balls"],
  [/\b(our )?errors?\b|\bmistakes?\b|\bunforced\b/, OUR_ERR, "Our errors"],
];
const ORD: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const num = (s: string) => (/^\d+$/.test(s) ? +s : ORD[s] ?? NaN);

export function parseQuery(text: string, roster: QueryPlayer[] = []): Parsed {
  let s = " " + text.toLowerCase().replace(/[’']s\b/g, "").replace(/[^a-z0-9#+ ]+/g, " ").replace(/\s+/g, " ") + " ";
  const q: ClipQuery = { codes: null, players: [], opp: [], zones: [], sets: [], rots: [] }, chips: string[] = [];
  const take = (re: RegExp, f: (m: RegExpMatchArray) => void) => { let m: RegExpMatchArray | null; const g = new RegExp(re.source, "g"); while ((m = g.exec(s))) f(m); s = s.replace(g, " "); };
  const N = "(\\d|one|two|three|four|five|six|first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)";

  // "… from the opponent", "… by the other team": the same plays, made by them
  let theirs = false;
  take(/\b(?:from|by|for) (?:the )?(?:opponents?|other team|them|their team|other side)\b/, () => { theirs = true; });
  take(/\b(?:opponents?|other team) (?=blocks?|stuffs?)/, () => { theirs = true; });
  // opponents' jerseys first ("their #7", "from their 12")
  take(new RegExp(`\\b(?:their|opponent|opponents|other team) (?:number |no |#)?#?(\\d{1,2})\\b`), (m) => { q.opp.push(m[1]); chips.push("Their #" + m[1]); });
  // where the ball went
  take(new RegExp(`\\b(?:to |in |into |at )?(?:area|zone|position|spot) ${N}\\b`), (m) => { const z = num(m[1]); if (z >= 1 && z <= 6) { q.zones.push(z); chips.push("To area " + z); } });
  take(/\b(?:to |into )?(?:the )?(?:deep )?(left|right) back( corner)?\b/, (m) => { const z = m[1] === "left" ? 5 : 1; q.zones.push(z); chips.push("To area " + z); });
  take(/\b(?:to |into )?(?:the )?middle back\b|\bdeep middle\b/, () => { q.zones.push(6); chips.push("To area 6"); });
  take(/\bshort\b/, () => { q.zones.push(2, 3, 4); chips.push("Front row (short)"); });
  // set and rotation
  take(new RegExp(`\\b${N} (?:set|game)\\b`), (m) => { const n = num(m[1]); if (n >= 1 && n <= 5) { q.sets.push(n); chips.push("Set " + n); } });
  take(new RegExp(`\\b(?:set|game) ${N}\\b`), (m) => { const n = num(m[1]); if (n >= 1 && n <= 5) { q.sets.push(n); chips.push("Set " + n); } });
  take(new RegExp(`\\b(?:rotation|rot|rotations) ${N}\\b`), (m) => { const n = num(m[1]); if (n >= 1 && n <= 6) { q.rots.push(n); chips.push("Rotation " + n); } });
  take(new RegExp(`\\b(?:s|r)(\\d)\\b`), (m) => { const n = +m[1]; if (n >= 1 && n <= 6) { q.rots.push(n); chips.push("Rotation " + n); } });
  // situation
  take(/\b(?:when |while |on |in )?(?:we were |we re |we are )?(?:receiving|in receive|on receive|in serve receive|siding out|side ?outs?|sideout)\b/, () => { q.serving = "them"; chips.push("In serve receive"); });
  take(/\b(?:when |while |on |in )(?:we were |we are )?(?:serving|our serve|serve)\b|\bin transition\b(?= points?)|\bpoint scoring\b/, () => { q.serving = "us"; chips.push("On our serve"); });
  // the ball before the swing: "off a perfect pass", "off a 2", "off a medium pass", "in system", "after a dig"
  const OFF = "(?:off|after|on|from) (?:an? |the )?";
  take(/\bin[- ]system\b/, () => { q.ctx = ["P3", "P2"]; chips.push("In system (off 2 or 3 passes)"); });
  take(/\bout[- ]of[- ]system\b/, () => { q.ctx = ["P1", "OTH"]; chips.push("Out of system"); });
  take(new RegExp(`\\b${OFF}(?:perfect|great|excellent|3|three)(?: pass(?:es)?)?\\b`), () => { q.ctx = ["P3"]; chips.push("Off perfect passes"); });
  take(new RegExp(`\\b${OFF}(?:good|medium|ok|okay|average|decent|middle|2|two)(?: pass(?:es)?)?\\b`), () => { q.ctx = ["P2"]; chips.push("Off 2 passes"); });
  take(new RegExp(`\\b${OFF}(?:bad|poor|rough|shanky|1|one)(?: pass(?:es)?)?\\b`), () => { q.ctx = ["P1"]; chips.push("Off bad (1) passes"); });
  take(new RegExp(`\\b${OFF}digs?\\b|\\bin transition\\b|\\btransition\\b`), () => { q.ctx = ["DIG"]; chips.push("In transition (off digs)"); });
  take(new RegExp(`\\b${OFF}free ?balls?\\b`), () => { q.ctx = ["FREE"]; chips.push("Off free balls"); });
  // attack details (tagged in film review): the set, the block, the shot
  const AT: [RegExp, string, string][] = [
    [/\bpipes?\b|\bbic\b/, "pipe", "Pipes"], [/\bslides?\b/, "slide", "Slides"], [/\bquicks?\b|\b1 balls?\b|\bone balls?\b|\bfirst tempo\b/, "quick", "Quicks"],
    [/\bback ?sets?\b|\bright side sets?\b|\bopposite sets?\b/, "back", "Back sets"], [/\bhigh balls?\b|\bhigh sets?\b|\b4 balls?\b|\bbail ?outs?\b/, "high", "High balls"],
    [/\bgo balls?\b|\bgo sets?\b|\bfast sets?\b|\bgos\b/, "go", "Go balls"], [/\b(?:setter )?dumps?\b|\bsetter attacks?\b/, "dump", "Setter dumps"],
  ];
  take(/\b(?:from |out of |in )?(?:the )?back ?row\b|\bbackrow\b/, () => { q.row = 0; chips.push("From the back row"); });
  take(/\b(?:from |in )?(?:the )?front ?row\b/, () => { q.row = 1; chips.push("From the front row"); });
  for (const [re, v, lbl] of AT) take(re, () => { (q.at ||= []).push(v); chips.push(lbl); });
  take(/\b(?:against|vs|into|through|with) (?:a |the )?(?:triple|three|3)(?: man| person)? blocks?\b|\b(?:triple|three|3) blockers\b/, () => { (q.bl ||= []).push(3); chips.push("Against 3 blockers"); });
  take(/\b(?:against|vs|into|through|with) (?:a |the )?(?:double|two|2)(?: man| person)? blocks?\b|\b(?:double|two|2) blockers\b|\bdouble blocks?\b/, () => { (q.bl ||= []).push(2); chips.push("Against 2 blockers"); });
  take(/\b(?:against|vs|into|with) (?:a |the )?(?:single|one|1|solo)(?: man| person)? blocks?\b|\b(?:one|1) blocker\b/, () => { (q.bl ||= []).push(1); chips.push("Against 1 blocker"); });
  take(/\b(?:against |with |vs )?no blocks?\b|\bno blockers?\b|\bopen nets?\b|\bunblocked\b/, () => { (q.bl ||= []).push(0); chips.push("No block"); });
  take(/\btips?\b|\btipped\b|\brolls?\b|\broll shots?\b|\boff[- ]?speed\b|\bdinks?\b/, () => { q.sh = "off"; chips.push("Off-speed"); });
  take(/\bhard swings?\b|\bhard hits?\b|\bswung hard\b|\bterminal swings?\b/, () => { q.sh = "hard"; chips.push("Hard swings"); });
  take(/\bclutch\b|\blate in (?:the )?sets?\b|\bafter 20\b|\b20\+|\bat 20\b|\bbig points?\b|\bcrunch time\b/, () => { q.clutch = true; chips.push("At 20+"); });
  take(/\bpoints? (?:we )?(?:lost|they won|against us)\b|\blost points?\b|\btheir points?\b/, () => { q.won = "them"; chips.push("Points they won"); });
  take(/\bpoints? (?:we )?won\b|\bwon points?\b|\bour points?\b|\bthat (?:won|scored)\b|\bscoring plays?\b/, () => { q.won = "us"; chips.push("Points we won"); });
  take(/\btags?\b|\bnotes?\b|\bflagged\b|\bmarked\b/, () => { q.tags = true; chips.push("Film tags"); });

  // players: "#12", "number 12", first or last names
  const jerseys: string[] = [];
  take(/(?:#|\bnumber |\bno )(\d{1,2})\b/, (m) => { jerseys.push(m[1]); });
  for (const p of roster) {
    const names = [p.first, p.last].filter((n) => n && n.length > 1).map((n) => n.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
    for (const n of names) if (new RegExp(`\\b${n}\\b`).test(s)) { if (!q.players.includes(p.id)) { q.players.push(p.id); chips.push(`#${p.num} ${p.first}`); } s = s.replace(new RegExp(`\\b${n}\\b`, "g"), " "); }
  }
  // "kills to 1" / "to 5" after a play word: a bare zone
  take(/\bto (\d)\b/, (m) => { const z = +m[1]; if (z >= 1 && z <= 6) { q.zones.push(z); chips.push("To area " + z); } });

  // plays
  const codes = new Set<string>();
  for (const [re, c, label] of PLAYS) if (re.test(s)) { c.forEach((x) => codes.add(x)); chips.push(label); s = s.replace(new RegExp(re.source, "g"), " "); }
  if (/\bevery point\b|\ball points\b|\bpoints?\b|\brallies\b/.test(s) && !codes.size && !q.won) { q.won = undefined; chips.push("Every point"); q.pointsOnly = true; }
  if (theirs && codes.size) {
    // what we log about them: their kills, their aces, their errors; their blocks are our attacks they blocked
    const map: Record<string, string> = { K: "OK", KT: "OK", SA: "OA", BS: "AB", BA: "AB", BT: "AB", BE: "AB" };
    const mapped = new Set<string>();
    for (const c of codes) mapped.add(OUR_ERR.includes(c) && c !== "BE" ? "OE" : map[c] || c);
    codes.clear(); mapped.forEach((c) => codes.add(c));
    chips.push("By the other team");
  }
  if (/\btheir blocks?\b|\bblocks? by them\b/.test(text.toLowerCase()) && codes.size && [...codes].every((c) => ["BS", "BA", "BT", "BE"].includes(c))) { codes.clear(); codes.add("AB"); chips.push("Our attacks they blocked"); }
  if (codes.size) q.codes = [...codes];
  // "#7" means their player when only their plays are asked for, otherwise ours
  const theirsOnly = !!q.codes && q.codes.every((c) => c === "OK" || c === "OA" || c === "OE");
  for (const n of jerseys) {
    if (theirsOnly) { q.opp.push(n); chips.push("Their #" + n); continue; }
    const p = roster.find((r) => r.num === n); if (p && !q.players.includes(p.id)) { q.players.push(p.id); chips.push(`#${p.num} ${p.first}`); }
  }
  if ((q.ctx || q.at || q.bl || q.sh || q.row != null) && !q.codes) q.codes = ["K", "KT", "AE", "AB", "TA"]; // "off perfect passes", "pipes", "tips" mean attacks
  // "errors off bad passes": only attacks have a pass before them, so it means hitting errors
  if ((q.ctx || q.at || q.bl || q.sh || q.row != null) && q.codes && q.codes.some((c) => !ATT.includes(c))) { const atk = q.codes.filter((c) => ATT.includes(c)); q.codes = atk.length ? atk : q.codes.some((c) => OUR_ERR.includes(c)) ? ["AE", "AB"] : ATT; }
  const empty = !q.codes && !q.players.length && !q.opp.length && !q.zones.length && !q.sets.length && !q.rots.length && !q.won && !q.serving && !q.ctx && !q.clutch && !q.tags && !q.pointsOnly && !q.at && !q.bl && !q.sh && q.row == null;
  return { q, chips: [...new Set(chips)], empty };
}

/** Hitting from a set of plays: kills, errors (incl. blocked), swings and hitting %. Null when there are no swings. */
export function attackLine(rows: LogEntry[]): { K: number; E: number; TA: number; hit: number } | null {
  let K = 0, E = 0, TA = 0;
  for (const l of rows) { if (l.kind !== "stat" || !ATT.includes(l.t)) continue; TA++; if (l.t === "K" || l.t === "KT") K++; else if (l.t === "AE" || l.t === "AB") E++; }
  return TA ? { K, E, TA, hit: (K - E) / TA } : null;
}
export const isAttackQuery = (q: ClipQuery) => !!q.codes && q.codes.length > 0 && q.codes.every((c) => ATT.includes(c));
/** Attack details, for breakdowns: the set and the block (only plays tagged with them). */
export const AT_SPLITS: [string, string][] = [["go", "Go (fast outside)"], ["high", "High ball"], ["back", "Back set"], ["pipe", "Pipe"], ["slide", "Slide"], ["quick", "Quick"], ["dump", "Setter dump"]];
export const BL_SPLITS: [number, string][] = [[0, "No block"], [1, "1 blocker"], [2, "2 blockers"], [3, "3 blockers"]];
/** The ball before the swing, for the "by the pass" breakdown. */
export const CTX_SPLITS: [string, string[]][] = [["Off a perfect (3) pass", ["P3"]], ["Off a 2 pass", ["P2"]], ["Off a bad (1) pass", ["P1"]], ["In transition (off a dig)", ["DIG"]], ["Off a free ball", ["FREE"]], ["Scramble / other", ["OTH"]]];

/** Does a log line pass the query? */
export function matchQuery(q: ClipQuery, l: LogEntry): boolean {
  if (q.ids) return (l.kind === "stat" || l.kind === "tag") && q.ids.includes(l.id);
  if (l.kind === "tag") {
    if (!q.tags && !q.note) return false;
    if (q.note && !l.note.toLowerCase().includes(q.note.toLowerCase())) return false;
    if (q.players.length && !(l.p && q.players.includes(l.p))) return false;
    return !q.sets.length || q.sets.includes(l.set);
  }
  if (l.kind !== "stat") return false;
  if (q.tags && !q.codes) return false;
  if (q.codes && !q.codes.includes(l.t)) return false;
  if (q.pointsOnly && !l.w) return false;
  if (q.players.length && !(l.p && q.players.includes(l.p))) return false;
  if (q.opp.length && !(l.op && q.opp.includes(l.op))) return false;
  if (q.zones.length && !(typeof l.z === "number" && q.zones.includes(l.z))) return false;
  if (q.sets.length && !q.sets.includes(l.set)) return false;
  if (q.rots.length && !(l.rot && q.rots.includes(l.rot))) return false;
  if (q.won && l.w !== q.won) return false;
  if (q.serving && l.sv !== q.serving) return false;
  if (q.ctx && !(l.cx && q.ctx.includes(l.cx))) return false;
  if (q.at && !(l.at && q.at.includes(l.at))) return false;
  if (q.bl && !(l.bl != null && q.bl.includes(l.bl))) return false;
  if (q.row != null && l.fr !== q.row) return false;
  if (q.sh && l.sh !== q.sh) return false;
  if (q.clutch) { const lim = l.set >= 5 ? 15 : 20, before = l.w === "us" ? [l.us - 1, l.them] : l.w === "them" ? [l.us, l.them - 1] : [l.us, l.them]; if (Math.max(before[0], before[1]) < lim) return false; }
  return true;
}

/** What the AI is asked to fill when the words aren't understood. */
export function aiQueryPrompt(text: string, roster: QueryPlayer[]): string {
  return `A volleyball coach is searching match film. Turn the request into JSON with these optional keys:
codes: array of play codes from K (kill), KT (kill off the block), AE (attack error), AB (attack blocked), TA (attack attempt), SA (ace), SI (serve in), SEN/SEO (serve error), P3/P2/P1/P0 (pass grades), D (dig), CV (block cover), DE (dig error), AST (assist), SATT (set), BHE (setting error), BS (solo block), BA (block assist), BT (block touch, ball stayed in play), BE (block error), FBR (free ball), OK (their kill), OA (their ace), OE (their error);
players: array of player ids from the roster; opp: array of their jersey numbers; zones: array of court areas 1-6 the ball went to; sets: array of set numbers; rots: array of our rotations 1-6;
won: "us" or "them" (who won the rally); serving: "us" or "them"; ctx: attack context array from P3, P2, P1, DIG, FREE, OTH; clutch: true for late in sets (20+); tags: true for film notes;
at: attack set types from go, high, back, pipe, slide, quick, dump; bl: blockers up, array of 0-3; sh: "hard" or "off" (tips and rolls); row: 0 for back-row swings, 1 for front-row.
Roster: ${roster.map((p) => `${p.id}=#${p.num} ${p.first} ${p.last}`).join("; ")}
Request: ${JSON.stringify(text)}
Answer with only the JSON object.`;
}
const CODES = new Set(["K", "KT", "AE", "AB", "TA", "SA", "SI", "SEN", "SEO", "SE", "P3", "P2", "P1", "P0", "D", "DE", "AST", "SATT", "BHE", "BS", "BA", "BT", "BE", "FBR", "OK", "OA", "OE", "CV"]);
/** Keep only well-formed fields from an AI answer. */
export function cleanAiQuery(x: any, roster: QueryPlayer[]): ClipQuery {
  const arr = (v: any) => (Array.isArray(v) ? v : []);
  const ints = (v: any, lo: number, hi: number) => arr(v).map((n: any) => +n).filter((n: number) => Number.isInteger(n) && n >= lo && n <= hi);
  const side = (v: any) => (v === "us" || v === "them" ? v : undefined);
  const codes = arr(x?.codes).map(String).filter((c: string) => CODES.has(c));
  const ids = new Set(roster.map((p) => p.id));
  return {
    codes: codes.length ? codes : null, players: arr(x?.players).map(String).filter((id: string) => ids.has(id)), opp: arr(x?.opp).map(String).filter((n: string) => /^\d{1,2}$/.test(n)),
    zones: ints(x?.zones, 1, 6), sets: ints(x?.sets, 1, 5), rots: ints(x?.rots, 1, 6), won: side(x?.won), serving: side(x?.serving),
    ctx: arr(x?.ctx).filter((c: any) => ["P3", "P2", "P1", "DIG", "FREE", "OTH"].includes(c)).length ? arr(x?.ctx).filter((c: any) => ["P3", "P2", "P1", "DIG", "FREE", "OTH"].includes(c)) : undefined,
    clutch: x?.clutch === true || undefined, tags: x?.tags === true || undefined,
    ...(arr(x?.at).filter((a: any) => AT_SPLITS.some(([k]) => k === a)).length ? { at: arr(x?.at).filter((a: any) => AT_SPLITS.some(([k]) => k === a)) } : {}),
    ...(ints(x?.bl, 0, 3).length ? { bl: ints(x?.bl, 0, 3) } : {}),
    ...(x?.sh === "hard" || x?.sh === "off" ? { sh: x.sh } : {}),
    ...(x?.row === 0 || x?.row === 1 ? { row: x.row } : {}),
  };
}
