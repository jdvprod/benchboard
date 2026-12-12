/** One rally, start to finish, from what the detector saw in each frame: people boxes and ball candidates.
 * Pure (the browser part, src/film/auto/run.ts, only feeds it frames), so the whole chain is tested on synthetic
 * rallies with a known answer. */
import { Cand, linkBall } from "./ballpath";
import { Det, trackPeople, trackAt, Track } from "./tracker";
import { bodyPx, findTouches, halfOf, labelTouches, RallyRead, reach, toucher, Touch } from "./rally";
import type { Hmg } from "../../motion/movement";

/** Which half a player is in at a touch, from where they stood just before (a jumping player's feet are off the floor,
 * which would put them on the wrong side of the net through the floor's homography). The lowest feet win. */
export function standing(tr: Track, t: number, h: Hmg): ReturnType<typeof halfOf> | null {
  const pts = tr.pts.filter((p) => p.t >= t - 0.7 && p.t <= t + 0.05);
  const p = pts.length ? pts.reduce((a, b) => (b.box[1] + b.box[3] > a.box[1] + a.box[3] ? b : a)) : trackAt(tr, t);
  return p ? halfOf(h, p.box) : null;
}

export interface FrameSeen { t: number; people: Det[]; balls: Cand[] }

export function readRally(frames: FrameSeen[], h: Hmg, opt: { start?: number; end?: number; tracks?: Track[] } = {}): RallyRead & { tracks: Track[]; ballSeen: number; path: { t: number; x: number; y: number }[] } {
  const tracks = opt.tracks || trackPeople(frames.map((f) => ({ t: f.t, dets: f.people })));
  const U = bodyPx(tracks);
  const ball = linkBall(frames.map((f) => ({ t: f.t, c: f.balls })), { maxSpeed: 25 * U });
  const seen = ball.filter((b) => b && !b.filled).length / Math.max(1, frames.length);
  const cuts = findTouches(ball, U);
  let lastTr: number | null = null, lastT = -9;
  const touches: Touch[] = cuts.map((c) => {
    const tr = toucher(tracks, c.t, c.x, c.y, c.r, c.t - lastT < 0.6 ? lastTr : null), side = tr ? standing(tr, c.t, h) : null;
    if (tr) { lastTr = tr.id; lastT = c.t; }
    return { t: c.t, x: c.x, y: c.y, track: tr?.id ?? null, half: side?.half ?? null, netDist: side?.netDist ?? null, ...(side ? { at: side.at } : {}) };
  });
  // a cut with no player within reach is the picture bending a long flight (perspective), not a touch
  // a touch: the ball's velocity jumps (in the toucher's own body heights a second, so the far court counts as much as
  // the near one), sharply, or less sharply when that player's reach fits the ball well
  const byT = new Map(cuts.map((c) => [c.t, c]));
  const real = touches.filter((t, i) => {
    if (i === 0) return true;
    const c = byT.get(t.t), tr = tracks.find((x) => x.id === t.track); if (!c || !tr) return false;
    const f = reach(tr, c.t, c.x, c.y, c.r); if (!f) return false;
    const dv = c.dv / f.bh;
    return dv >= 2 || (dv >= 1 && f.d < 1);
  });
  labelTouches(real);
  return { start: opt.start ?? frames[0]?.t ?? 0, end: opt.end ?? frames[frames.length - 1]?.t ?? 0, touches: real, server: real[0]?.half ?? null, winner: null, winnerFrom: null, tracks, ballSeen: seen, path: ball.filter((b): b is NonNullable<typeof b> => !!b && !b.filled).map((b) => ({ t: b.t, x: b.x, y: b.y })) };
}

/** Where the ball was in play, from the times it was seen on a quick look: sightings less than 4 s apart are one
 * stretch; a stretch needs two sightings (a ball rolled back to the server is one glimpse), and gets a lead-in for
 * the serve toss and a second after. */
export function playSpans(seen: number[], o: { gap?: number; before?: number; after?: number } = {}): { start: number; end: number }[] {
  const gap = o.gap ?? 4, before = o.before ?? 2.5, after = o.after ?? 1.5, out: { start: number; end: number }[] = [];
  let a = -1, b = -1, n = 0;
  const close = () => { if (n >= 2) out.push({ start: Math.max(0, a - before), end: b + after }); };
  for (const t of seen.slice().sort((x, y) => x - y)) { if (a >= 0 && t - b <= gap) { b = t; n++; } else { if (a >= 0) close(); a = b = t; n = 1; } }
  if (a >= 0) close();
  return out;
}
