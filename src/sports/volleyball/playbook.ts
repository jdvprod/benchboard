/** The playbook: common defenses, blocking schemes, serve-receive shapes and hitting plays, as spots on our half of the court.
 * x runs 0–9 m left to right seen from behind our end line; y runs 0 (our end line) to 9 (the net).
 * Spots are in rotation order: right back, right front, middle front, left front, left back, middle back. */
export type PlayKind = "defense" | "block" | "receive" | "rotation" | "attack" | "rally" | "transition" | "mine";
export interface Spot {
  r: string; name: string; x: number; y: number; to?: [number, number] | null; via?: [number, number] | null; lib?: boolean;
  /** timed waypoints [x, y, k] (k = 0–1 through the play), joined by a smooth curve; she leaves her start at t0 */
  keys?: [number, number, number][]; t0?: number;
  /** when she takes off to hit or block (k); she's in the air for a real hang time */
  jump?: number;
}
export interface Play {
  id: string; kind: PlayKind; name: string; note: string; spots: Spot[]; ball?: [number, number, number] | null;
  /** the ball's path: [x, y, z, k, extra arc in meters] keyframes (serve, pass, set, attack) */
  flight?: [number, number, number, number, number?][];
  /** seconds for one run at normal speed */
  dur?: number;
  /** shared with the team on FloorCall Live */ shared?: boolean;
}

/** Plays arriving from the server are checked before they are drawn: six spots, real numbers, short text. */
export function cleanPlays(raw: unknown): Play[] {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null);
  const xy = (v: unknown): [number, number] | null => { if (!Array.isArray(v)) return null; const x = num(v[0], -3, 12), y = num(v[1], -4, 9); return x === null || y === null ? null : [x, y]; };
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  const out: Play[] = [];
  for (const p of raw.slice(0, 60) as any[]) {
    if (!p || !Array.isArray(p.spots) || p.spots.length !== 6) continue;
    const spots: Spot[] = []; for (const s of p.spots) { const at = xy([s?.x, s?.y]); if (!at) break; spots.push({ r: str(s.r, 3), name: str(s.name, 20), x: at[0], y: at[1], to: xy(s.to), via: xy(s.via), lib: !!s.lib }); }
    if (spots.length !== 6) continue;
    p.spots.forEach((s: any, i: number) => {
      const keys = Array.isArray(s?.keys) ? (s.keys as unknown[]).slice(0, 10).map((k: any) => (Array.isArray(k) ? [num(k[0], -3, 12), num(k[1], -4, 9), num(k[2], 0, 1)] : null)).filter((k): k is [number, number, number] => !!k && k.every((v) => v !== null)) : [];
      if (keys.length) spots[i].keys = keys;
      const t0 = num(s?.t0, 0, 1), j = num(s?.jump, 0, 1); if (t0 !== null) spots[i].t0 = t0; if (j !== null) spots[i].jump = j;
    });
    const b = Array.isArray(p.ball) ? [num(p.ball[0], -3, 12), num(p.ball[1], -4, 22), num(p.ball[2], 0, 8)] : null;
    const fl = Array.isArray(p.flight) ? (p.flight as unknown[]).slice(0, 12).map((f: any) => (Array.isArray(f) ? [num(f[0], -3, 12), num(f[1], -4, 22), num(f[2], 0, 8), num(f[3], 0, 1), num(f[4] ?? 0, 0, 8)] : null)).filter((f): f is [number, number, number, number, number] => !!f && f.every((v) => v !== null)) : [];
    const dur = num(p.dur, 0.5, 12);
    out.push({ id: str(p.id, 40) || "p" + out.length, kind: "mine", name: str(p.name, 40) || "Play", note: str(p.note, 600), spots, ball: b && b.every((v) => v !== null) ? (b as [number, number, number]) : null, ...(fl.length ? { flight: fl } : {}), ...(dur !== null ? { dur } : {}) });
  }
  return out;
}

export const KIND_LABEL: Record<PlayKind, string> = { defense: "Defenses", block: "Blocking", receive: "Serve receive", rotation: "5-1 receive, rotation by rotation", attack: "Hitting plays", rally: "Full plays, pass to kill", transition: "Coverage and transition", mine: "My plays" };
type XY = [number, number];
const NAMES: Record<string, string> = { S: "Setter", OH: "Outside", MB: "Middle", RS: "Right side", L: "Libero", DS: "Def. spec." };
const six = (roles: string[], at: XY[], to: (XY | null)[] = [], via: (XY | null)[] = []): Spot[] => roles.map((r, i) => ({ r, name: NAMES[r] || r, x: at[i][0], y: at[i][1], to: to[i] || null, via: via[i] || null, lib: r === "L" }));

// base defense: where everyone waits before the other team attacks
const DR = ["S", "RS", "MB", "OH", "L", "OH"];
const BASE_D: XY[] = [[7.5, 4], [7.5, 8.3], [4.5, 8.3], [1.5, 8.3], [1.5, 4], [4.5, 2.2]];
const def = (id: string, name: string, note: string, to: (XY | null)[], ball: [number, number, number] | null): Play => ({ id, kind: "defense", name, note, spots: six(DR, BASE_D, to), ball });
const LEFT: [number, number, number] = [8, 9.5, 2.9], RIGHT: [number, number, number] = [1, 9.5, 2.9], MID: [number, number, number] = [4.5, 9.5, 2.9];

// serve receive: setter front right at the net
const RR = ["OH", "S", "MB", "OH", "L", "RS"];
// hitting plays: setter comes from right back to the target, three front-row hitters
const AR = ["S", "RS", "MB", "OH", "L", "OH"];
const ATT: XY[] = [[6.3, 8.4], [8.3, 5.4], [4.6, 5.8], [0.5, 5.2], [2.2, 3.2], [5.8, 2.6]];
const SET: [number, number, number] = [6.3, 8.6, 2.5];
const hit = (id: string, name: string, note: string, to: (XY | null)[], via: (XY | null)[] = []): Play => ({ id, kind: "attack", name, note, spots: six(AR, ATT, to, via), ball: SET });
const GO: XY = [0.9, 8.3], ONE: XY = [5.5, 8.3], BACK: XY = [8.3, 8.3];

export const LIBRARY: Play[] = [
  { id: "base", kind: "defense", name: "Base defense", note: "Where the six wait while the other team passes and sets. Front row at the net ready to block, back row balanced for a setter dump or an overpass.", spots: six(DR, BASE_D), ball: null },
  def("perimeter-out", "Perimeter vs outside", "Also called middle-back. Two blockers close on their outside hitter. The back row stays deep along the lines and the end line, and the off-blocker drops to the attack line for the sharp cross and tips.", [[8.4, 3.4], [8.1, 8.6], [7.3, 8.6], [3.2, 5.8], [1, 2.6], [5.6, 0.7]], LEFT),
  def("perimeter-rs", "Perimeter vs right side", "The same shape mirrored for an attack from their right side: block with your outside and middle, right front drops off the net.", [[8, 2.6], [5.8, 5.8], [1.7, 8.6], [0.9, 8.6], [0.6, 3.4], [3.4, 0.7]], RIGHT),
  def("rotation", "Rotation defense", "The line digger comes up behind the block to take tips. Middle back rotates to the line and left back slides to the deep cross corner. Strong against teams that tip and roll a lot.", [[7.7, 6.3], [8.1, 8.6], [7.3, 8.6], [2.4, 5.2], [2.6, 1.4], [8, 1.8]], LEFT),
  def("middle-up", "Middle-up (6 up)", "Middle back plays short behind the block for tips and balls off the block's hands. The two wing diggers own the deep corners, so they must cover a lot of floor.", [[8.2, 2], [8.1, 8.6], [7.3, 8.6], [2.8, 5.6], [1.2, 2], [5.6, 5.6]], LEFT),
  def("middle-middle", "Middle-middle", "Middle back sits in the heart of the court and reads the hitter. Simple to teach and good against teams that hit a lot of off-speed to the middle.", [[8.3, 3], [8.1, 8.6], [7.3, 8.6], [2.8, 6], [1, 3], [4.8, 4.2]], LEFT),
  def("vs-middle", "Defending the middle", "Against a quick in the middle: your middle blocks, the left front helps, and the back row squeezes the seams either side of the block.", [[7.6, 3.4], [7, 6.2], [4.5, 8.6], [3.6, 8.6], [1.4, 3.4], [4.5, 1]], MID),
  def("free-ball", "Free ball", "The other team can't attack. Everyone calls \"free\": front row drops off the net to pass and get ready to hit, the setter runs to the target.", [[6.3, 8.4], [7.9, 5.6], [4.5, 7.2], [1.3, 5.4], [2.8, 2.8], [5.6, 2.8]], [4.5, 10.5, 4]),

  { id: "bunch", kind: "block", name: "Bunch block", note: "Blockers start close together in the middle. It takes away the quick and the pipe and makes double blocks easier, but the pins have further to travel to the antenna.", spots: six(DR, [[7.5, 4], [6.2, 8.5], [4.5, 8.5], [2.8, 8.5], [1.5, 4], [4.5, 2.2]]), ball: null },
  { id: "spread", kind: "block", name: "Spread block", note: "Pin blockers start wide, near the antennas. It handles fast sets to the outside, but your middle is alone against the quick.", spots: six(DR, [[7.5, 4], [8.2, 8.5], [4.5, 8.5], [0.8, 8.5], [1.5, 4], [4.5, 2.2]]), ball: null },
  { id: "triple", kind: "block", name: "Triple block on the outside", note: "All three front-row players close on their best outside hitter. Use it on a high, slow set. The back row has to cover every tip.", spots: six(DR, BASE_D, [[8.3, 3], [8.2, 8.6], [7.4, 8.6], [6.6, 8.6], [2.4, 4.6], [5.4, 1.2]]), ball: LEFT },

  { id: "w", kind: "receive", name: "Five-player W", note: "Five passers in a W: three up, two back. It covers the whole court and suits younger teams. The setter waits at the net.", spots: six(RR, [[7.5, 5.6], [6.6, 8.5], [4.5, 6], [1.5, 5.6], [3, 2.6], [6, 2.6]]), ball: null },
  { id: "u", kind: "receive", name: "Four-player U", note: "Four passers in a cup. The middle hides at the net so they can run their approach without passing.", spots: six(RR, [[7.6, 5], [6.6, 8.6], [4.4, 8.4], [1.4, 5], [3.2, 2.8], [5.8, 2.8]]), ball: null },
  { id: "three", kind: "receive", name: "Three passers", note: "Your three best passers take every serve. Hitters stay out of the way and start their approach early. The standard at higher levels.", spots: six(RR, [[7.2, 3.4], [6.6, 8.6], [4, 8.4], [0.8, 6.6], [1.8, 3.4], [4.5, 3]]), ball: null },

  hit("go", "Go / hut (4)", "A fast set to the left antenna for your outside. The middle runs a quick to hold their middle blocker.", [null, BACK, ONE, GO, null, null]),
  hit("one", "Quick (1)", "The middle is in the air as the setter touches the ball, right in front of the setter. Needs a good pass.", [null, null, ONE, null, null, null]),
  hit("31", "31 / shoot", "A fast, low set to the middle in the gap between their middle and outside blockers.", [null, BACK, [3.2, 8.3], GO, null, null]),
  hit("slide", "Slide", "The middle runs behind the setter along the net and hits off one foot near the right antenna. Hard for their middle to follow.", [null, [5.2, 8.3], [8.2, 8.3], GO, null, null], [null, null, [6.4, 6.6], null, null, null]),
  hit("back-one", "Back quick (A)", "A quick set right behind the setter. Pairs well with a go to keep blockers apart.", [null, null, [7.1, 8.3], GO, null, null]),
  hit("x", "X (cross)", "The middle goes up for a quick. The right side crosses behind the middle and hits a second-tempo ball in the middle. The blocker has to pick one.", [null, [4.6, 8.2], ONE, GO, null, null], [null, [6.4, 6.2], null, null, null, null]),
  hit("tandem", "Tandem", "The outside comes inside and hits right behind the middle's quick. Two hitters, one blocker.", [null, BACK, ONE, [5, 7.9], null, null]),
  hit("double-quick", "Double quick", "Quicks in front of and behind the setter at the same time. The setter chooses after seeing their middle move.", [null, [7.1, 8.3], ONE, GO, null, null]),
  hit("pipe", "Pipe / bic", "A back-row attack through the middle, taking off behind the attack line. The middle's quick pulls the block up first. A bic is the same play, set faster and lower.", [null, BACK, ONE, GO, null, [4.8, 6.3]]),
  hit("red", "Back set (5 / red)", "A set behind the setter to the right antenna for your right side.", [null, BACK, ONE, null, null, null]),
];


// ---------- more defense and blocking ----------
LIBRARY.push(
  def("vs-pipe", "Perimeter vs the pipe", "Their back-row hitter attacks through the middle. Your middle and right front double block in the middle; the left front drops for the tip, and the back row spreads along the deep line.", [[7.8, 2.4], [5.4, 8.6], [4.4, 8.6], [1.6, 6], [1.2, 2.4], [4.5, 0.9]], [4.5, 12.5, 3]),
  def("down-ball", "Down ball", "They can't jump and swing, so they'll hit a standing ball. Nobody blocks: the front row drops back to the attack line and the back row goes deep. Call \"down\".", [[8, 2.6], [7.8, 6.6], [4.5, 6.8], [1.2, 6.6], [1, 2.6], [4.5, 1.2]], [4.5, 11, 2.2]),
  def("vs-dump", "Defending the setter dump", "Their setter is front row and can attack the second ball. Your left front blocks the setter (\"setter's up\"); the left back creeps forward for the tip; the rest stay in base.", [[7.4, 3.2], [7.4, 7.6], [3.6, 8.6], [2.7, 8.6], [1.8, 6], [4.5, 4]], [2.7, 9.6, 2.7]),
  { id: "swing", kind: "block", name: "Swing block start", note: "Blockers start a step off the net and swing their arms as they move, like a hitter's approach. Higher and faster to the pins than the step-close footwork; most college and older club teams block this way.", spots: six(DR, [[7.5, 4], [7.2, 7.9], [4.5, 7.9], [1.8, 7.9], [1.5, 4], [4.5, 2.2]], [null, [8.2, 8.6], [7.4, 8.6], null, null, null]), ball: LEFT },
);

// ---------- 5-1 serve receive, all six rotations ----------
// spots in zone order: right back, right front, middle front, left front, left back, middle back. Three passers (two outsides
// and the libero); the setter hides, then releases to the target as the ball is served (arrow).
const T: XY = [6.3, 8.3];
const rot = (n: number, where: string, roles: string[], at: XY[], to: (XY | null)[], via: (XY | null)[] = []): Play => ({ id: "rot" + n, kind: "rotation", name: `Rotation ${n}: setter ${where}`, note: "", spots: six(roles, at, to, via), ball: null });
const ROTS: Play[] = [
  rot(1, "right back", ["S", "OH", "MB", "RS", "OH", "L"], [[8.5, 2.6], [7.2, 4.4], [4.5, 8.2], [1, 8.2], [1.8, 4.2], [4.5, 3.6]], [T, null, null, [8.3, 8.2]], [null, null, null, [4.6, 6.6]]),
  rot(2, "right front", ["L", "S", "OH", "MB", "RS", "OH"], [[7.2, 3.8], [8, 8.2], [2.6, 4.6], [0.8, 8.2], [0.8, 2], [4.8, 3.4]], [null, T]),
  rot(3, "middle front", ["OH", "MB", "S", "OH", "L", "RS"], [[7.6, 3.8], [8.4, 8.2], [6, 8.2], [1.4, 4.8], [3.4, 3.2], [6, 1.6]], [null, null, T]),
  rot(4, "left front", ["RS", "OH", "MB", "S", "OH", "L"], [[8.5, 2.2], [7.4, 4.4], [4.6, 8.2], [1.4, 8.2], [1.6, 3.8], [4.4, 3.4]], [null, null, null, T], [null, null, null, [3.9, 7.4]]),
  rot(5, "left back", ["L", "RS", "OH", "MB", "S", "OH"], [[7.6, 3.8], [8.5, 8.2], [3.4, 4.6], [1, 8.3], [1.2, 6.4], [5.6, 3.4]], [null, null, null, null, T], [null, null, null, null, [3.8, 7.4]]),
  rot(6, "middle back", ["OH", "MB", "RS", "OH", "L", "S"], [[7.4, 3.8], [8.6, 8.2], [6.2, 8.3], [1.4, 4.8], [4, 3.4], [5.8, 6.6]], [null, null, null, null, null, T]),
];
const ROT_NOTES = [
  "The setter starts in the right-back corner and runs to the target as the ball is served. Your right side starts at left front, hidden at the net, and switches to the right after the serve.",
  "The easiest rotation: the setter is already at the net. Three passers cover the court; the outside in the middle front passes and then hits from the left.",
  "The setter is middle front, so they only have to slide right. The opposite hides deep in the middle back behind the setter, out of the passers' way.",
  "The setter is left front and has the longest run along the net. The middle hides at the net in front of the setter so the overlap is legal.",
  "The setter starts behind the left-front middle and cuts across the court behind the passers. Passers should leave the setter a lane.",
  "The setter hides behind the opposite in the middle and releases straight up to the target. Watch the overlap with the libero to the setter's left.",
];
ROTS.forEach((r, i) => { r.note = ROT_NOTES[i] + " Overlap is checked at the serve: front players in front of the back player behind them, and in order left to right."; });
LIBRARY.push(...ROTS);

// ---------- coverage and transition ----------
LIBRARY.push(
  hit("cover-left", "Hitter coverage: outside", "Everyone gets low around the hitter for a ball blocked straight back down. Three close in a cup (middle, setter, libero), two deeper to fill the gaps.", [[3.2, 7.6], [4.6, 4.4], [2.1, 7.1], [0.9, 8], [0.9, 6.2], [2.6, 4]]),
  hit("cover-right", "Hitter coverage: right side", "The same cup on the right side: setter and middle close, the libero along the line, the outsides deep.", [[7, 7], [8.3, 8], [6.1, 7.4], [4.4, 4.4], [8.1, 6], [6.6, 4]]),
);
LIBRARY.forEach((p) => { if (p.id === "cover-left" || p.id === "cover-right") p.kind = "transition"; });

// ---------- full plays: serve, pass, set, kill, everyone moving ----------
// receive shape: setter hidden right back, right side and middle at the net, outside, libero and back-row outside passing
const START: XY[] = [[7.9, 6.4], [8.5, 8.2], [4.6, 8.1], [1.5, 4.6], [4.4, 3.6], [7.3, 3.8]];
const SERVE: [number, number, number, number, number] = [4.5, 19.6, 2.6, 0, 0];
const PASS: [number, number, number, number, number] = [4.4, 3.95, 0.8, 0.22, 1.4];
const AT_SETTER: [number, number, number, number, number] = [6.3, 8.45, 2.5, 0.42, 1.7];
interface Run { pre: XY; take: XY; tc: number }
const OH_GO: Run = { pre: [-0.3, 5.3], take: [0.9, 8], tc: 0.58 }, OH_HIGH: Run = { pre: [-0.4, 5.1], take: [0.9, 8], tc: 0.72 };
const MB_1: Run = { pre: [4.9, 6.4], take: [5.5, 8], tc: 0.49 }, MB_31: Run = { pre: [3.6, 6.3], take: [3.2, 8], tc: 0.53 };
const MB_A: Run = { pre: [6.3, 6.3], take: [7.2, 8], tc: 0.5 }, MB_SLIDE: Run = { pre: [5.6, 6.9], take: [8.3, 8.1], tc: 0.57 };
const RS_RED: Run = { pre: [9.4, 5.6], take: [8.4, 8], tc: 0.6 }, PIPE: Run = { pre: [5.2, 3.3], take: [4.6, 5.6], tc: 0.62 };
function rally(id: string, name: string, note: string, o: { runs: (Run | null)[]; set: number; arc: number; land: XY; dump?: boolean }): Play {
  const sp = six(AR, START);
  const h = o.runs[o.set]!, pipe = h === o.runs[5];
  // setter to the target, libero to the serve, then both cover the hitter
  const side = h.take[0] < 4.5 ? 1 : -1, cover = (dx: number, y: number): XY => [Math.max(0.3, Math.min(8.7, h.take[0] + side * dx)), y];
  sp[0].t0 = 0.05; sp[0].keys = [[T[0], T[1] - 0.1, 0.38], [T[0], T[1] - 0.1, 0.44], ...(o.dump ? [] : [[...cover(1.8, 7.4), h.tc + 0.08] as [number, number, number]])];
  sp[4].t0 = 0.1; sp[4].keys = [[4.4, 3.85, 0.2], [4.4, 3.85, 0.3], [...cover(0.9, pipe ? 3.6 : 6.4), h.tc + 0.1]];
  o.runs.forEach((r, i) => { if (!r) return; sp[i].t0 = Math.max(0.2, r.tc - 0.34); sp[i].keys = [[r.pre[0], r.pre[1], r.tc - 0.2], [r.take[0], r.take[1], r.tc - 0.07]]; sp[i].jump = r.tc - 0.07; });
  if (!o.runs[1]) { sp[1].t0 = 0.24; sp[1].keys = [[...cover(2.4, 6.2), h.tc - 0.08]]; }
  if (!o.runs[2]) { sp[2].t0 = 0.26; sp[2].keys = [[...cover(1.2, 7), h.tc + 0.06]]; }
  if (!o.runs[3]) { sp[3].t0 = 0.24; sp[3].keys = [[...cover(1.4, 5.2), h.tc + 0.08]]; }
  if (!o.runs[5]) { sp[5].t0 = 0.26; sp[5].keys = [[...cover(0.4, 4.6), h.tc + 0.1]]; }
  if (o.dump) sp[0].jump = 0.4;
  const hitAt: [number, number, number, number, number] = o.dump ? [T[0] - 0.2, 8.7, 2.7, 0.47, 0.1] : [h.take[0], h.take[1] + (pipe ? 0.9 : 0.35), 3.05, h.tc, o.arc];
  return { id, kind: "rally", name, note, spots: sp, dur: 4.4, flight: [SERVE, PASS, AT_SETTER, hitAt, [o.land[0], o.land[1], 0, hitAt[3] + 0.07, o.dump ? 0.25 : 0]] };
}
LIBRARY.push(
  rally("r-go", "Pass, set the outside", "The bread-and-butter play: a good pass, the middle runs a quick to freeze their middle blocker, and the setter puts up a go to the outside. Libero and setter cover the hitter.", { runs: [null, RS_RED, MB_1, OH_GO, null, PIPE], set: 3, arc: 0.9, land: [7.2, 15.6] }),
  rally("r-quick", "Pass, quick to the middle", "When the pass is perfect, the fastest kill in volleyball: the middle is in the air as the setter touches the ball.", { runs: [null, RS_RED, MB_1, OH_GO, null, null], set: 2, arc: 0.22, land: [3.2, 12.4] }),
  rally("r-red", "Back set to the right side", "The middle's quick holds their blockers in the middle, then the setter sets behind to the right side.", { runs: [null, RS_RED, MB_1, OH_GO, null, null], set: 1, arc: 1, land: [1.6, 16] }),
  rally("r-slide", "Slide behind the setter", "The middle runs along the net behind the setter and hits off one foot. Their middle has to chase.", { runs: [null, null, MB_SLIDE, OH_GO, null, PIPE], set: 2, arc: 0.5, land: [2.2, 14.8] }),
  rally("r-31", "31 in the gap", "The middle hits a fast set between their middle and outside blockers while the outside runs a go.", { runs: [null, RS_RED, MB_31, OH_GO, null, null], set: 2, arc: 0.45, land: [6, 14.6] }),
  rally("r-pipe", "Pipe off the quick", "The middle's quick pulls their middle blocker up; the back-row outside takes off behind the attack line and hits the pipe through the middle.", { runs: [null, RS_RED, MB_1, OH_GO, null, PIPE], set: 5, arc: 1.1, land: [4, 16.4] }),
  rally("r-a", "Back quick with a go", "A quick behind the setter while the outside runs a go: two hitters as far apart as possible.", { runs: [null, null, MB_A, OH_GO, null, null], set: 2, arc: 0.25, land: [5.8, 12.8] }),
  rally("r-tandem", "Tandem behind the quick", "The outside comes inside and hits a step behind the middle's quick. Their middle blocker jumps with the first hitter.", { runs: [null, RS_RED, MB_1, { pre: [3.2, 5.6], take: [4.6, 8], tc: 0.56 }, null, null], set: 3, arc: 0.55, land: [8, 13] }),
  rally("r-dump", "Setter dump", "Their blockers watch the hitters, so the front-row setter jumps and tips the second ball over into the open court.", { runs: [null, RS_RED, MB_1, OH_GO, null, null], set: 2, arc: 0, land: [5.4, 10.4], dump: true }),
  rally("r-high", "Out of system: high ball", "The pass is off, so there's no quick. A high, hittable set to the outside, everyone covering. Hitters wait and approach late.", { runs: [null, null, null, OH_HIGH, null, null], set: 3, arc: 2.6, land: [6.4, 16] }),
);

// ---------- more hitting plays, receive shapes and defenses ----------
LIBRARY.push(
  hit("gap", "Gap (3)", "A low set to the middle hitter halfway between the setter and the left antenna, in the seam between their blockers.", [null, BACK, [3.6, 8.3], GO, null, null]),
  hit("shoot-right", "Shoot to the right side (D)", "A fast, flat set to the right side, quicker than a red. Beats a slow middle blocker.", [null, [8.3, 8.3], ONE, GO, null, null]),
  hit("fake-x", "Fake X", "The right side starts the cross like an X, then plants and goes back out to the antenna. Their blockers follow the fake.", [null, [8.2, 8.2], ONE, GO, null, null], [null, [6, 6.5], null, null, null, null]),
  hit("d-ball", "Back-row D", "A back-row attack from right back, behind the attack line, off a set to the right. Gives a fourth hitter when the setter is front row.", [null, BACK, ONE, GO, null, [7.6, 5.6]]),
  { id: "two-pass", kind: "receive", name: "Two passers", note: "Only the libero and one outside pass; everyone else gets out of the way and into their approach. For strong passers against a weaker serving team.", spots: six(RR, [[8.6, 7.2], [6.6, 8.5], [4.4, 8.4], [2.6, 3.6], [6, 3.4], [8.8, 5.6]]), ball: null },
  { id: "four-pass", kind: "receive", name: "Four passers with the libero", note: "Two outsides, the libero and the right side share the court. A good middle ground for teams still building passers.", spots: six(RR, [[7.4, 3.8], [6.6, 8.5], [4.4, 8.4], [1.2, 4.6], [3.4, 3.6], [5.6, 3.9]]), ball: null },
  def("rotation-rs", "Rotation vs right side", "The rotation defense mirrored for an attack from their right side: the left back comes up behind the block for tips and the middle back rotates to the line.", [[6.4, 1.4], [6.6, 5.2], [1.7, 8.6], [0.9, 8.6], [1.3, 6.3], [1, 1.8]], RIGHT),
  { id: "commit", kind: "block", name: "Commit on the quick", note: "Your middle jumps with their quick hitter whether the ball goes there or not. Use it against a team that kills you with the quick; the pins have to help on everything else.", spots: six(DR, BASE_D, [null, null, [4, 8.6], null, null, null]), ball: MID },
  { id: "triple-rs", kind: "block", name: "Triple block on the right side", note: "All three close on their right-side hitter. The back row spreads deep and someone owns the tip.", spots: six(DR, BASE_D, [[6.6, 4.6], [2.4, 8.6], [1.6, 8.6], [0.8, 8.6], [0.8, 3], [3.6, 1.2]]), ball: RIGHT },
  rally("r-x", "X play", "The middle goes up for a quick in front of the setter; the right side crosses behind the middle and hits the second ball in the middle. Their middle blocker can only take one.", { runs: [null, { pre: [7.4, 6], take: [4.6, 8], tc: 0.58 }, MB_1, OH_GO, null, null], set: 1, arc: 0.6, land: [7.8, 14] }),
  rally("r-double", "Double quick", "Two quicks at once, in front of and behind the setter. The setter picks the hitter their middle didn't follow.", { runs: [null, { pre: [7.6, 6.4], take: [7.2, 8], tc: 0.5 }, MB_1, OH_GO, null, null], set: 1, arc: 0.25, land: [6.5, 12.8] }),
  rally("r-dball", "Back-row D off the quick", "The quick holds their middle; the back-row outside hits from right back behind the attack line.", { runs: [null, null, MB_1, OH_GO, null, { pre: [8.4, 3.4], take: [7.6, 5.6], tc: 0.62 }], set: 5, arc: 1.1, land: [1.8, 15.8] }),
);
{ // out of system: the pass is off the net, so the setter chases it
  const h = LIBRARY.find((p) => p.id === "r-high")!;
  h.flight![2] = [5, 6.3, 2.4, 0.42, 1.8];
  h.spots[0].keys = [[5, 6.2, 0.4], [5, 6.2, 0.46], ...h.spots[0].keys!.slice(2)];
}

export const blankPlay = (): Play => ({ id: "", kind: "mine", name: "New play", note: "", spots: six(DR, BASE_D), ball: null });
