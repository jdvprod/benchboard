/** Jump counting from a phone's motion sensor, worn snug at the small of the back (a $15 running belt works).
 * In the air, the phone is in free fall and the sensor reads almost zero; on the floor it reads 1 g or more. So a jump
 * is a stretch of near-zero, and its length is the hang time: height = g·t²/8, the same way the lab apps and jump mats
 * work. The landing spike says how hard she landed. Streaming, so it runs through a whole practice. Pure, unit tested. */

export const G = 9.81;
export interface SensorJump { t: number; flight: number; height: number; impact: number }

const FREE = 0.45 * G; // below this the sensor is falling (worn on the back it reads a little above zero in the air)
const MIN_AIR = 0.12, MAX_AIR = 1.1, AFTER = 0.2, GAP = 0.3, LAND = 1.3 * G;

export class JumpCounter {
  jumps: SensorJump[] = [];
  private airFrom: number | null = null; private highRun = 0; private landT = 0; private landPeak = 0; private pending: { t0: number; t1: number; peak: number } | null = null;
  private lastEnd = -Infinity; samples = 0; private lastT = -Infinity;
  /** One reading: time in seconds and the size of the acceleration (gravity included) in m/s². Returns a jump when one finishes. */
  push(t: number, a: number): SensorJump | null {
    if (!Number.isFinite(a) || t <= this.lastT) return null;
    this.lastT = t; this.samples++;
    let done: SensorJump | null = null;
    if (this.pending) {
      this.pending.peak = Math.max(this.pending.peak, a);
      if (t - this.pending.t1 >= AFTER) {
        const p = this.pending, flight = p.t1 - p.t0;
        // a real landing hits (even a soft one, knees bent, tops 1.3 g at the back); a phone set down or swung doesn't free-fall then spike like this
        if (p.peak >= LAND) { done = { t: p.t0, flight, height: (G * flight * flight) / 8, impact: p.peak / G }; this.jumps.push(done); this.lastEnd = p.t1; }
        this.pending = null;
      }
    }
    if (a < FREE) { this.highRun = 0; if (this.airFrom == null && !this.pending && t - this.lastEnd > GAP) this.airFrom = t; }
    else if (this.airFrom != null) {
      // two readings back above the line ends the flight (one alone is jitter)
      // the landing's peak counts from its first reading: a short spike (a soft landing, a slow sensor) is often only that one
      if (++this.highRun === 1) { this.landT = t; this.landPeak = a; } else this.landPeak = Math.max(this.landPeak, a);
      if (this.highRun >= 2) {
        const flight = this.landT - this.airFrom;
        if (flight >= MIN_AIR && flight <= MAX_AIR) this.pending = { t0: this.airFrom, t1: this.landT, peak: this.landPeak };
        this.airFrom = null; this.highRun = 0;
      }
    }
    return done;
  }
  get best() { return this.jumps.reduce((m, j) => Math.max(m, j.height), 0); }
  get avg() { return this.jumps.length ? this.jumps.reduce((s, j) => s + j.height, 0) / this.jumps.length : 0; }
  get hardest() { return this.jumps.reduce((m, j) => Math.max(m, j.impact), 0); }
}

/** Runs a recorded stream through the counter. */
export function detectJumps(s: { t: number; a: number }[]): SensorJump[] {
  const c = new JumpCounter(); for (const x of s) c.push(x.t, x.a); c.push((s[s.length - 1]?.t ?? 0) + 1, G); return c.jumps;
}

/** A practice for tests: standing, squat-and-jump with a given hang time, a hard landing, and some walking noise. */
export function synthSensor(flights: number[], hz = 60, seed = 3): { t: number; a: number }[] {
  let r = seed; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280 - 0.5);
  const out: { t: number; a: number }[] = []; let t = 0;
  const add = (secs: number, f: (u: number) => number) => { const n = Math.round(secs * hz); for (let i = 0; i < n; i++) { out.push({ t, a: f(i / n) + rnd() * 0.8 }); t += 1 / hz; } };
  for (const fl of flights) {
    add(1.2, () => G + Math.sin(t * 9) * 1.2);          // walking about
    add(0.25, (u) => G - 4 * Math.sin(u * Math.PI));     // dip
    add(0.2, (u) => G + 12 * Math.sin(u * Math.PI));     // push off
    add(fl, () => 0.25);                                  // in the air
    add(0.12, (u) => G + 30 * Math.sin(u * Math.PI));    // landing
    add(0.6, () => G);
  }
  return out;
}
