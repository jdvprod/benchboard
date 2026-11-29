/** The admin page's growth numbers, summed up the way an investor or accelerator application asks for them. */
export interface GrowthWeek { week: string; active: number; prev: number; kept: number; matches: number; newTeams: number; newUsers: number; followers: number; posts: number; helperLinks: number }
export interface GrowthSummary { active: number; activeBefore: number; growth: number | null; weekly: number | null; retention: number | null; matches4: number; followers: number; teams: number; helper4: number }

const sum = (xs: GrowthWeek[], k: keyof GrowthWeek) => xs.reduce((s, x) => s + (Number(x[k]) || 0), 0);

/** The current week is partial, so "now" means the last full week. Growth compares it with four weeks earlier;
 *  retention is how many of each week's active teams came back the week after, over the last four full weeks. */
export function summarize(weeks: GrowthWeek[], followers: number, teams: number): GrowthSummary {
  const full = weeks.slice(0, -1), last = full[full.length - 1], before = full[full.length - 5];
  const active = last?.active || 0, activeBefore = before?.active || 0;
  const growth = activeBefore ? active / activeBefore - 1 : null;
  const weekly = growth != null && growth > -1 ? Math.pow(1 + growth, 1 / 4) - 1 : null;
  const recent = full.slice(-4), prev = sum(recent, "prev");
  return { active, activeBefore, growth, weekly, retention: prev ? sum(recent, "kept") / prev : null, matches4: sum(recent, "matches"), followers, teams, helper4: sum(recent, "helperLinks") };
}

const pct = (x: number) => (x >= 0 ? "" : "−") + Math.round(Math.abs(x) * 100) + "%";
export function applicationText(s: GrowthSummary): string {
  return [
    `${s.active} teams were active last week (tracked a match or ran a practice in FloorCall)${s.growth != null ? `, ${s.growth >= 0 ? "up" : "down"} ${pct(Math.abs(s.growth))} from ${s.activeBefore} four weeks earlier${s.weekly != null ? ` (${pct(s.weekly)} a week)` : ""}` : ""}.`,
    s.retention != null ? `${pct(s.retention)} of active teams came back the following week, over the last four weeks.` : "",
    `${s.matches4} matches tracked in the last four weeks.`,
    `${s.followers} family phones follow teams on FloorCall Live, across ${s.teams} teams.`,
    s.helper4 ? `Coaches sent ${s.helper4} stats helper links to parents in the last four weeks.` : "",
  ].filter(Boolean).join("\n");
}
