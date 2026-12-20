/** A player's progress across skills from their saved motion-lab reps (newest first, as stored): a rating per skill
 * (the latest mechanics score, and the change since the rep before), an overall rating, personal bests, and how many
 * weeks in a row they've filmed. Pure, so it's unit tested. */
export interface RepLite { at: string; skill: string; test?: string; score: number | null; jump: number | null }
export interface SkillRating { skill: string; score: number; change: number | null; reps: number; best: number; at: string }

const RATED = ["serve", "pass", "set", "attack", "block"];
export function skillRatings(reps: RepLite[]): { skills: SkillRating[]; overall: number | null } {
  const skills: SkillRating[] = [];
  for (const k of RATED) {
    const rs = reps.filter((r) => r.skill === k && r.score != null);
    if (!rs.length) continue;
    skills.push({ skill: k, score: rs[0].score!, change: rs.length > 1 ? rs[0].score! - rs[1].score! : null, reps: rs.length, best: Math.max(...rs.map((r) => r.score!)), at: rs[0].at });
  }
  return { skills, overall: skills.length ? Math.round(skills.reduce((a, s) => a + s.score, 0) / skills.length) : null };
}

/** the best jump (m) and best mechanics score per skill, before this rep */
export function bestBefore(reps: RepLite[], skill: string, test?: string) {
  const same = reps.filter((r) => r.skill === skill && (r.test || "") === (test || ""));
  const js = same.map((r) => r.jump).filter((x): x is number => x != null), ss = same.map((r) => r.score).filter((x): x is number => x != null);
  return { jump: js.length ? Math.max(...js) : null, score: ss.length ? Math.max(...ss) : null, n: same.length };
}

const monday = (iso: string) => { const d = new Date(iso.slice(0, 10) + "T12:00:00Z"), w = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - w); return d.toISOString().slice(0, 10); };
/** weeks in a row (Monday to Sunday) with at least one saved rep, counting back from this week or last week */
export function weekStreak(reps: RepLite[], today: string): number {
  const weeks = new Set(reps.map((r) => monday(r.at)));
  const d = new Date(monday(today) + "T12:00:00Z");
  if (!weeks.has(d.toISOString().slice(0, 10))) d.setUTCDate(d.getUTCDate() - 7); // this week isn't over yet
  let n = 0; while (weeks.has(d.toISOString().slice(0, 10))) { n++; d.setUTCDate(d.getUTCDate() - 7); }
  return n;
}
