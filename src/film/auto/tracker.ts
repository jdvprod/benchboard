/** Following players from frame to frame: tracking by detection, after ByteTrack (Zhang et al. 2021, MIT license;
 * written fresh here). Each frame's person boxes are matched to the tracks already running, first the confident boxes,
 * then the faint ones (a player half hidden behind the net or a teammate still counts), using how much each box
 * overlaps where the track was heading (a constant-velocity guess). Unmatched confident boxes start new tracks; tracks
 * unseen for a while end. Pure: boxes in, tracks out. */

export type Box = [number, number, number, number]; // x, y, w, h in image pixels (top-left corner)
export interface Det { box: Box; score: number }
export interface TrackPt { t: number; box: Box; score: number; guess?: boolean }
export interface Track { id: number; pts: TrackPt[] }

export const iou = (a: Box, b: Box) => {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const u = a[2] * a[3] + b[2] * b[3] - inter;
  return u > 0 ? inter / u : 0;
};

interface Live { id: number; box: Box; v: [number, number, number, number]; lost: number; pts: TrackPt[]; hits: number }
const predict = (l: Live): Box => [l.box[0] + l.v[0], l.box[1] + l.v[1], Math.max(4, l.box[2] + l.v[2]), Math.max(4, l.box[3] + l.v[3])];

/** Greedy matching by overlap (best pairs first): plenty for a dozen players a frame. */
function match(tr: Live[], ds: Det[], min: number): { pairs: [Live, Det][]; tLeft: Live[]; dLeft: Det[] } {
  const cand: [number, Live, Det][] = [];
  for (const l of tr) { const p = predict(l); for (const d of ds) { const o = iou(p, d.box); if (o >= min) cand.push([o, l, d]); } }
  cand.sort((a, b) => b[0] - a[0]);
  const usedT = new Set<Live>(), usedD = new Set<Det>(), pairs: [Live, Det][] = [];
  for (const [, l, d] of cand) { if (usedT.has(l) || usedD.has(d)) continue; usedT.add(l); usedD.add(d); pairs.push([l, d]); }
  return { pairs, tLeft: tr.filter((l) => !usedT.has(l)), dLeft: ds.filter((d) => !usedD.has(d)) };
}

/** frames: the person boxes found in each sampled frame. Tracks shorter than `minLen` points are dropped. */
export function trackPeople(frames: { t: number; dets: Det[] }[], opt: { high?: number; low?: number; maxLost?: number; minLen?: number } = {}): Track[] {
  const high = opt.high ?? 0.5, low = opt.low ?? 0.15, maxLost = opt.maxLost ?? 12, minLen = opt.minLen ?? 5;
  let live: Live[] = [], next = 1; const done: Live[] = [];
  for (const f of frames) {
    const hi = f.dets.filter((d) => d.score >= high), lo = f.dets.filter((d) => d.score >= low && d.score < high);
    const a = match(live, hi, 0.2);
    const b = match(a.tLeft, lo, 0.4); // the faint boxes only continue tracks, never start them
    for (const [l, d] of [...a.pairs, ...b.pairs]) {
      const nv: [number, number, number, number] = [d.box[0] - l.box[0], d.box[1] - l.box[1], d.box[2] - l.box[2], d.box[3] - l.box[3]];
      // the velocity is smoothed so one jittery box doesn't throw the next guess off
      l.v = l.v.map((x, i) => (l.hits > 1 ? 0.6 * x + 0.4 * nv[i] : nv[i])) as Live["v"];
      l.box = d.box; l.lost = 0; l.hits++; l.pts.push({ t: f.t, box: d.box, score: d.score });
    }
    for (const l of b.tLeft) { l.lost++; l.box = predict(l); l.v = [l.v[0] * 0.8, l.v[1] * 0.8, 0, 0]; }
    for (const d of a.dLeft) live.push({ id: next++, box: d.box, v: [0, 0, 0, 0], lost: 0, hits: 1, pts: [{ t: f.t, box: d.box, score: d.score }] });
    const keep: Live[] = [];
    for (const l of live) (l.lost > maxLost ? done : keep).push(l);
    live = keep;
  }
  return done.concat(live).filter((l) => l.pts.length >= minLen).map((l) => ({ id: l.id, pts: l.pts })).sort((a, b) => a.id - b.id);
}

/** Where a track was at time t (its nearest point within `tol` seconds), or null. */
export function trackAt(tr: Track, t: number, tol = 0.25): TrackPt | null {
  let best: TrackPt | null = null, bd = tol;
  for (const p of tr.pts) { const d = Math.abs(p.t - t); if (d <= bd) { bd = d; best = p; } }
  return best;
}
/** The feet: bottom middle of the box. */
export const feet = (b: Box): [number, number] => [b[0] + b[2] / 2, b[1] + b[3]];
