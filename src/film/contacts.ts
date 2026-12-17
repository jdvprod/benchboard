/** Ball contacts from the film's sound. A hand, forearm or block meeting the ball makes a short, sharp pop: the sound
 *  jumps from the gym's background in a few milliseconds and is gone within about 50 ms. A whistle is long and tonal,
 *  a shout rises slowly, and shoe squeaks are narrow-band and drawn out, so "sudden, loud against the last moment,
 *  and quickly gone" picks out contacts (and some claps from the bench, which the film reader filters by asking
 *  whether the ball and a player were there).
 *  The idea is the one behind GPT-6.3 Astra's tennis demo (listen for each hit, then follow the ball between hits), done
 *  on the device with a few multiplications per sample. Streaming and pure: fed the same mono samples as the whistle
 *  finder (rallies.ts), so one pass over a two-hour film finds both. */

export interface Hit { t: number; /** loudness over the moment before, dB */ s: number }

export class HitListener {
  hits: Hit[] = [];
  private block: number; private prevX = 0; private acc = 0; private n = 0; private idx = 0;
  private bg = 0; private prevE = 0; private recent: number[] = []; // last blocks' energies, newest last
  private pending: { at: number; peak: number; bg: number }[] = [];
  private lastOnset = -1e9;
  constructor(private sr: number) { this.block = Math.max(16, Math.round(sr * 0.004)); }

  push(samples: ArrayLike<number>) {
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i], d = x - 0.97 * this.prevX; this.prevX = x; // pre-emphasis: the pop is bright, the gym's rumble isn't
      this.acc += d * d;
      if (++this.n === this.block) { this.onBlock(this.acc / this.block); this.acc = 0; this.n = 0; }
    }
  }

  private onBlock(e: number) {
    const k = this.idx++, bt = this.block / this.sr;
    this.recent.push(e); if (this.recent.length > 24) this.recent.shift();
    // settle candidates once 60 ms have passed: the energy 40–60 ms after the peak has to have fallen away
    while (this.pending.length && k - this.pending[0].at >= 15) {
      const c = this.pending.shift()!, tail = this.recent.slice(-5), late = tail.reduce((a, b) => a + b, 0) / tail.length;
      if (late < c.peak * 0.25) this.hits.push({ t: Math.round((c.at * bt) * 1000) / 1000, s: Math.round(10 * Math.log10(c.peak / c.bg) * 10) / 10 });
    }
    const p = this.pending[this.pending.length - 1];
    if (p && k - p.at <= 3) { p.peak = Math.max(p.peak, e); this.prevE = e; return; } // the pop's own few milliseconds
    if (this.bg === 0) this.bg = e;
    const sudden = e > this.bg * 8 && e > this.prevE * 3 && e > 1e-7, apart = (k - this.lastOnset) * bt >= 0.08;
    if (sudden && apart) { this.pending.push({ at: k, peak: e, bg: this.bg }); this.lastOnset = k; }
    // the background follows the gym, not the pops
    this.bg += 0.03 * (Math.min(e, this.bg * 4) - this.bg);
    this.prevE = e;
  }
}

/** Contacts in a mono recording (tests, or a short clip decoded in one go). */
export function hitsOf(samples: ArrayLike<number>, sr: number): Hit[] { const h = new HitListener(sr); h.push(samples); return h.hits; }

/** What's worth keeping with the match: contacts in its rallies (with a little lead-in for the serve), as times to
 *  the hundredth of a second. Dead time and warm-ups drop out, so a long film keeps a few kilobytes. */
export function keepHits(hits: Hit[], rallies: { start: number; end: number }[], minDb = 9): number[] {
  const out: number[] = [];
  for (const h of hits) if (h.s >= minDb && rallies.some((r) => h.t >= r.start - 1.5 && h.t <= r.end + 0.5)) out.push(Math.round(h.t * 100) / 100);
  return out;
}

/** The nearest contact to `t`, within `tol` seconds. */
export function nearHit(hits: readonly number[] | undefined, t: number, tol: number): number | null {
  if (!hits?.length) return null;
  let lo = 0, hi = hits.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (hits[m] < t) lo = m + 1; else hi = m; }
  let best: number | null = null;
  for (const i of [lo - 1, lo]) if (i >= 0 && i < hits.length && Math.abs(hits[i] - t) <= tol && (best == null || Math.abs(hits[i] - t) < Math.abs(best - t))) best = hits[i];
  return best;
}
