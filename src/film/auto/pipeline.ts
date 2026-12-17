/** One rally, start to finish, from what the detector saw in each frame: people boxes and ball candidates.
 * Pure (the browser part, src/film/auto/run.ts, only feeds it frames), so the whole chain is tested on synthetic
 * rallies with a known answer. */
import { Cand, linkBall } from "./ballpath";
import { Det, trackPeople, trackAt, Track } from "./tracker";
import { bodyPx, findTouches, halfOf, labelTouches, RallyRead, reach, toucher, Touch } from "./rally";
import type { Hmg } from "../../motion/movement";
import { nearHit } from "../contacts";

/** Which half a player is in at a touch, from where they stood just before (a jumping player's feet are off the floor,
 * which would put them on the wrong side of the net through the floor's homography). The lowest feet win. */
export function standing(tr: Track, t: number, h: Hmg): ReturnType<typeof halfOf> | null {
  const pts = tr.pts.filter((p) => p.t >= t - 0.7 && p.t <= t + 0.05);
  const p = pts.length ? pts.reduce((a, b) => (b.box[1] + b.box[3] > a.box[1] + a.box[3] ? b : a)) : trackAt(tr, t);
  return p ? halfOf(h, p.box) : null;
}

/** Where a free-flying ball was at `t`, from seen points of one flight: x and y each fitted as a parabola in time.
 *  Needs four points, and won't reach further than half a second past them. */
export function arcAt(pts: { t: number; x: number; y: number }[], t: number): [number, number] | null {
  if (pts.length < 4) return null;
  const near = Math.min(...pts.map((p) => Math.abs(p.t - t))); if (near > 0.5) return null;
  const tc = pts.reduce((s, p) => s + p.t, 0) / pts.length;
  const fit = (k: "x" | "y") => {
    // least squares for v = a + b·u + c·u², u = t − tc
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, v0 = 0, v1 = 0, v2 = 0;
    for (const p of pts) { const u = p.t - tc, v = p[k]; s0++; s1 += u; s2 += u * u; s3 += u * u * u; s4 += u * u * u * u; v0 += v; v1 += v * u; v2 += v * u * u; }
    const M = [[s0, s1, s2, v0], [s1, s2, s3, v1], [s2, s3, s4, v2]];
    for (let i = 0; i < 3; i++) { let m = i; for (let r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[m][i])) m = r; [M[i], M[m]] = [M[m], M[i]]; if (Math.abs(M[i][i]) < 1e-12) return null; for (let r = 0; r < 3; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c < 4; c++) M[r][c] -= f * M[i][c]; } }
    const [a, b, c] = [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]], u = t - tc;
    return a + b * u + c * u * u;
  };
  const x = fit("x"), y = fit("y");
  return x == null || y == null ? null : [x, y];
}

export interface FrameSeen { t: number; people: Det[]; balls: Cand[] }

/** `hits`: ball-contact sounds (contacts.ts), sorted times in seconds. A sharp velocity change the camera half-saw counts
 *  when a contact was heard then, and a contact heard while the camera lost the ball becomes a touch when a player was
 *  within reach of where the ball went missing or reappeared. */
export function readRally(frames: FrameSeen[], h: Hmg, opt: { start?: number; end?: number; tracks?: Track[]; hits?: readonly number[] } = {}): RallyRead & { tracks: Track[]; ballSeen: number; path: { t: number; x: number; y: number }[] } {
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
    const dv = c.dv / f.bh, heard = nearHit(opt.hits, c.t, 0.1) != null;
    return dv >= 2 || (dv >= 1 && f.d < 1) || (heard && dv >= 0.5 && f.d < 1.5);
  });
  if (opt.hits?.length) {
    // the sound's clock is finer than the frames': a touch heard within a couple of frames takes the sound's time
    for (const t of real) { const hit = nearHit(opt.hits, t.t, 0.07); if (hit != null) t.t = hit; }
    // contacts the camera missed: the ball vanished (behind a player, against the far wall) right when one was heard.
    // Where it was then: the flight before the gap carried forward, and the flight after it carried back (free flight is
    // a parabola in the picture's x and y over time), so both should meet at the contact.
    const seenPts = ball.filter((b): b is NonNullable<typeof b> => !!b && !b.filled);
    const t0 = frames[0]?.t ?? 0, t1 = frames[frames.length - 1]?.t ?? 0;
    const added: { t: number; a: number; b: number }[] = [];
    for (const ht of opt.hits) {
      if (ht < t0 + 0.2 || ht > t1 - 0.2 || real.some((t) => Math.abs(t.t - ht) < 0.15)) continue;
      if (seenPts.some((b) => Math.abs(b.t - ht) < 0.1)) continue; // the camera had the ball then and saw no change: not ours (a clap, a ball on the next court)
      const pre = seenPts.filter((b) => b.t < ht && b.t >= ht - 0.8).slice(-8), post = seenPts.filter((b) => b.t > ht && b.t <= ht + 0.8).slice(0, 8);
      // the ball's size in the picture says how far away it is (a ball by a far back-row passer can sit, in the picture,
      // on a front-row player's head), so each guess carries the size from its side of the gap
      const sizeOf = (ps: typeof pre) => (ps.length ? ps.reduce((s, p) => s + p.r, 0) / ps.length : undefined);
      const guesses = ([[arcAt(pre, ht), sizeOf(pre.slice(-3))], [arcAt(post, ht), sizeOf(post.slice(0, 3))]] as [[number, number] | null, number | undefined][]).filter(([g]) => !!g) as [[number, number], number | undefined][];
      let best: { tr: Track; d: number; at: [number, number] } | null = null;
      for (const [g, r] of guesses) {
        const tr = toucher(tracks, ht, g[0], g[1], r); if (!tr) continue;
        const f = reach(tr, ht, g[0], g[1], r); if (f && f.d < 2 && (!best || f.d < best.d)) best = { tr, d: f.d, at: g };
      }
      if (!best) continue;
      const side = standing(best.tr, ht, h);
      real.push({ t: ht, x: best.at[0], y: best.at[1], track: best.tr.id, half: side?.half ?? null, netDist: side?.netDist ?? null, ...(side ? { at: side.at } : {}), heard: true });
      added.push({ t: ht, a: pre[pre.length - 1]?.t ?? ht - 0.8, b: post[0]?.t ?? ht + 0.8 });
    }
    // the ball reappearing after such a gap looks like a touch to the camera; with the real contact heard inside the
    // gap, a silent "touch" right at its edge is that artefact
    for (const g of added) for (let i = real.length - 1; i >= 0; i--) { const t = real[i]; if (!t.heard && nearHit(opt.hits, t.t, 0.1) == null && (Math.abs(t.t - g.a) < 0.07 || Math.abs(t.t - g.b) < 0.07)) real.splice(i, 1); }
    real.sort((a, b) => a.t - b.t);
  }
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
