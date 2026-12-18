/** Self-scout: what an opponent scouting your film would learn about you, so you can fix it before they use it.
 *  Each finding names the pattern, the numbers behind it and a fix. Pure: takes the aggregate of the matches in view. */
import { zoneOf, type Agg } from "./engine";
import { passAvg } from "./metrics";

export interface Finding { key: string; title: string; text: string; fix: string; weight: number; /** practice category the fix belongs to */ cat: string }

const pct = (a: number, b: number) => Math.round((a / b) * 100);

export function selfScout(A: Agg, name: (id: string) => string): Finding[] {
  const out: Finding[] = [];
  // 1. the passer they'll serve
  const passers = Object.entries(A.ps).filter(([, s]) => s.R >= 10).map(([id, s]) => ({ id, R: s.R, avg: passAvg(s)! }));
  const weak = passers.sort((a, b) => a.avg - b.avg)[0], rest = passers.slice(1);
  const restR = rest.reduce((a, p) => a + p.R, 0), teamAvg = restR ? rest.reduce((a, p) => a + p.avg * p.R, 0) / restR : null;
  if (weak && teamAvg != null && passers.length >= 2 && teamAvg - weak.avg >= 0.25)
    out.push({ key: "serve", cat: "Serve receive", title: `They'll serve ${name(weak.id)}`, weight: 3 + (teamAvg - weak.avg) * 4,
      text: `${name(weak.id)} passes ${weak.avg.toFixed(2)} on ${weak.R} serves; the rest of the team passes ${teamAvg.toFixed(2)}. Any team that charts serve receive will find that.`,
      fix: `Shrink ${name(weak.id)}'s zone in serve receive, and add reps against tough servers this week.` });
  // 2. the rotation that breaks down
  const rots = [1, 2, 3, 4, 5, 6].map((r) => ({ r, ...A.rot[r] })).filter((x) => x.rn >= 8);
  const so = A.so.n ? A.so.w / A.so.n : null, bad = rots.sort((a, b) => a.rw / a.rn - b.rw / b.rn)[0];
  if (bad && so != null && so - bad.rw / bad.rn >= 0.12)
    out.push({ key: "rot", cat: "Game play", title: `Rotation ${bad.r} is where they'll go for runs`, weight: 3 + (so - bad.rw / bad.rn) * 8,
      text: `You side out ${pct(bad.rw, bad.rn)}% in rotation ${bad.r} (${bad.rw} of ${bad.rn}), against ${Math.round(so * 100)}% overall. A coach who tracks rotations will save a tough server for it.`,
      fix: `Run serve receive and first-ball attack from rotation ${bad.r}; check who passes and who's left to hit there.` });
  // 3. out of system, the setter goes to one hitter
  const oos: Record<string, number> = {}; let oosN = 0;
  for (const k of ["P1", "OTH"] as const) for (const [id, l] of Object.entries(A.ctx[k]?.p || {})) { oos[id] = (oos[id] || 0) + l.TA; oosN += l.TA; }
  const go = Object.entries(oos).sort((a, b) => b[1] - a[1])[0];
  if (go && oosN >= 12 && go[1] / oosN >= 0.5)
    out.push({ key: "oos", cat: "Attacking", title: `Out of system, everyone knows where the ball's going`, weight: 2 + (go[1] / oosN) * 3,
      text: `Off a bad pass or a scramble, ${pct(go[1], oosN)}% of your swings go to ${name(go[0])} (${go[1]} of ${oosN}). Blockers will be waiting there.`,
      fix: `Give a second hitter a bail-out set (a high back set or a back-row option) and rep it from bad passes.` });
  // 4. one hitter in a rotation
  for (let r = 1; r <= 6; r++) {
    const L = Object.entries(A.atkRot[r] || {}), n = L.reduce((a, [, l]) => a + l.TA, 0), top = L.sort((a, b) => b[1].TA - a[1].TA)[0];
    if (top && n >= 10 && top[1].TA / n >= 0.6)
      out.push({ key: "atkrot" + r, cat: "Attacking", title: `Rotation ${r}: ${name(top[0])} takes most of the swings`, weight: 1.5 + (top[1].TA / n) * 2,
        text: `In rotation ${r}, ${name(top[0])} takes ${pct(top[1].TA, n)}% of the swings (${top[1].TA} of ${n}). A scouted team will commit its block there.`,
        fix: `Add a play for another hitter in rotation ${r}, even a quick or a slide off a good pass, to keep the middle blocker honest.` });
  }
  // 5. a hitter's favorite spot
  const spots: Record<string, Record<string, number>> = {};
  for (const l of A.locs) if (l.p && (l.t === "K" || l.t === "TA" || l.t === "AE") && l.y < 9) { const z = zoneOf(l.x, l.y); if (z && z !== "out") (spots[l.p] ||= {})[z] = (spots[l.p][z] || 0) + 1; }
  for (const [id, zs] of Object.entries(spots)) {
    const n = Object.values(zs).reduce((a, b) => a + b, 0), top = Object.entries(zs).sort((a, b) => b[1] - a[1])[0];
    if (n >= 10 && top[1] / n >= 0.5)
      out.push({ key: "spot" + id, cat: "Attacking", title: `${name(id)}'s go-to shot`, weight: 1.5 + (top[1] / n) * 2,
        text: `${pct(top[1], n)}% of ${name(id)}'s charted swings land in zone ${top[0]} (${top[1]} of ${n}). A defense will start a digger there.`,
        fix: `Work a second shot (line or cut) in hitting lines until it holds up under pressure.` });
  }
  // 6. missed serves hand over points
  const se = A.T.SE + A.T.SEN + A.T.SEO, sa = A.T.SA, srvN = Object.values(A.srv).reduce((a, s) => a + s.n, 0);
  if (srvN >= 30 && se / srvN >= 0.15)
    out.push({ key: "se", cat: "Serving", title: `You give away points at the service line`, weight: 2 + (se / srvN) * 6,
      text: `${pct(se, srvN)}% of serves miss (${se} of ${srvN}), with ${sa} aces. Teams that know it will just keep the ball in play and wait.`,
      fix: `Serve to targets in practice with a consequence for a miss; keep the tough serve for the right moment.` });
  return out.sort((a, b) => b.weight - a.weight);
}
