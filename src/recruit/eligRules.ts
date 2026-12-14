/** College eligibility planner: core courses against the NCAA Division I and II distribution rules, the Division I 10/7 rule,
 *  core-course GPA, and the NAIA freshman standard. Pure; the page is Eligibility.tsx.
 *  Rules as published by the NCAA and NAIA (checked December 2026). Only courses on the high school's NCAA core-course list count,
 *  and the Eligibility Center makes the real decision, so the page says so plainly. */

export type Subj = "eng" | "math" | "sci" | "soc" | "other";
export type Grade = "A" | "B" | "C" | "D" | "F" | "";
export interface Course { id: string; name: string; subj: Subj; year: 9 | 10 | 11 | 12; credit: number; grade: Grade; lab?: boolean }

export const SUBJECTS: [Subj, string][] = [["eng", "English"], ["math", "Math (Algebra I or higher)"], ["sci", "Natural or physical science"], ["soc", "Social science"], ["other", "World language, philosophy or religion"]];
export const SUBJ_SHORT: Record<Subj, string> = { eng: "English", math: "Math", sci: "Science", soc: "Social science", other: "Other core" };
export const POINTS: Record<Exclude<Grade, "">, number> = { A: 4, B: 3, C: 2, D: 1, F: 0 };

type Bucket = Subj | "ems" | "add";
export interface Rule { name: string; need: Partial<Record<Bucket, number>>; gpa: number; tenSeven: boolean }
export const RULES: Record<"d1" | "d2", Rule> = {
  d1: { name: "NCAA Division I", need: { eng: 4, math: 3, sci: 2, ems: 1, soc: 2, add: 4 }, gpa: 2.3, tenSeven: true },
  d2: { name: "NCAA Division II", need: { eng: 3, math: 2, sci: 2, ems: 3, soc: 2, add: 4 }, gpa: 2.2, tenSeven: false },
};
export const BUCKET_LABEL: Record<Bucket, string> = { eng: "English", math: "Math", sci: "Science", soc: "Social science", other: "Other", ems: "Extra English, math or science", add: "Additional core" };
const EMS = new Set<Subj>(["eng", "math", "sci"]);

const earned = (c: Course) => c.grade !== "" && c.grade !== "F";
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface Fill { bucket: Bucket; need: number; have: number }
export interface Check {
  rule: Rule; fills: Fill[]; total: number; gpa: number | null;
  tenSeven?: { total: number; ems: number; ok: boolean };
  lab: boolean; ok: boolean; short: string[];
}

/** Puts course credits into the rule's areas: a subject's own area first, then the extra English/math/science area,
 *  then additional core. Best grades go first, as the Eligibility Center uses the best combination. */
export function allocate(courses: Course[], rule: Rule) {
  const room: Record<string, number> = { ...rule.need } as any;
  const have: Record<string, number> = {};
  let pts = 0, cr = 0;
  const sorted = courses.filter((c) => c.credit > 0).sort((a, b) => (POINTS[b.grade as "A"] ?? -1) - (POINTS[a.grade as "A"] ?? -1));
  for (const c of sorted) {
    let left = c.credit;
    const put = (b: Bucket) => { const n = Math.min(left, room[b] || 0); if (n <= 0) return; room[b] -= n; have[b] = (have[b] || 0) + n; left -= n; if (c.grade) { pts += POINTS[c.grade] * n; cr += n; } };
    if (c.subj !== "other") put(c.subj);
    if (EMS.has(c.subj)) put("ems");
    put("add");
  }
  return { have, gpa: cr ? r2(pts / cr) : null };
}

/** Where a student stands for one division. `planned` counts courses with no grade yet as if passed. */
export function check(courses: Course[], rule: Rule, planned = false): Check {
  const use = courses.filter((c) => earned(c) || (planned && c.grade === ""));
  const { have } = allocate(use, rule);
  // GPA only from graded courses, the ones that count
  const graded = allocate(courses.filter((c) => c.grade !== ""), rule).gpa;
  const fills = (Object.keys(rule.need) as Bucket[]).map((b) => ({ bucket: b, need: rule.need[b]!, have: r2(have[b] || 0) }));
  const total = r2(fills.reduce((s, f) => s + f.have, 0));
  const short: string[] = [];
  for (const f of fills) if (f.have < f.need) short.push(`${BUCKET_LABEL[f.bucket]}: ${fmt(f.need - f.have)} more`);
  if (graded != null && graded < rule.gpa) short.push(`Core GPA ${graded.toFixed(2)} is below ${rule.gpa.toFixed(1)}`);
  let tenSeven: Check["tenSeven"];
  if (rule.tenSeven) {
    const early = courses.filter((c) => c.year <= 11 && (earned(c) || (planned && c.grade === "")));
    const t = r2(early.reduce((s, c) => s + c.credit, 0)), e = r2(early.filter((c) => EMS.has(c.subj)).reduce((s, c) => s + c.credit, 0));
    tenSeven = { total: t, ems: e, ok: t >= 10 && e >= 7 };
    if (!tenSeven.ok) short.push(`10/7: ${fmt(Math.min(t, 10))} of 10 before senior year (${fmt(Math.min(e, 7))} of 7 in English, math or science)`);
  }
  const lab = use.some((c) => c.subj === "sci" && c.lab);
  return { rule, fills, total, gpa: graded, tenSeven, lab, ok: !short.length, short };
}

export const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ""));

export interface Naia { gpa?: number; topHalf?: boolean; act?: number; sat?: number }
/** NAIA entering freshman: a 2.3 overall high school GPA on its own, or two of three (2.0 GPA, top half of class, ACT 18 or SAT 970). */
export function naia(x: Naia): { ok: boolean | null; met: string[]; missing: string[] } {
  if (x.gpa != null && x.gpa >= 2.3) return { ok: true, met: ["Overall GPA of 2.3 or higher"], missing: [] };
  const parts: [string, boolean | undefined][] = [
    ["Overall GPA of 2.0 or higher", x.gpa == null ? undefined : x.gpa >= 2.0],
    ["Top half of the graduating class", x.topHalf],
    ["ACT 18 or SAT 970", x.act == null && x.sat == null ? undefined : (x.act ?? 0) >= 18 || (x.sat ?? 0) >= 970],
  ];
  const met = parts.filter(([, v]) => v === true).map(([l]) => l), missing = parts.filter(([, v]) => v !== true).map(([l]) => l);
  const unknown = parts.filter(([, v]) => v === undefined).length;
  return { ok: met.length >= 2 ? true : met.length + unknown < 2 ? false : null, met, missing };
}

/** A starter plan most US high schools fit: four years of English, three of math, two of science, two of social science,
 *  and two of a world language. Grades blank, so it counts as planned until the student fills them in. */
export function starter(id: () => string): Course[] {
  const row = (name: string, subj: Subj, year: Course["year"], lab = false): Course => ({ id: id(), name, subj, year, credit: 1, grade: "", lab: lab || undefined });
  return [
    row("English 9", "eng", 9), row("English 10", "eng", 10), row("English 11", "eng", 11), row("English 12", "eng", 12),
    row("Algebra I", "math", 9), row("Geometry", "math", 10), row("Algebra II", "math", 11),
    row("Biology", "sci", 9, true), row("Chemistry", "sci", 10, true), row("Physics", "sci", 11, true),
    row("World History", "soc", 10), row("US History", "soc", 11),
    row("Spanish I", "other", 9), row("Spanish II", "other", 10),
    row("Government", "soc", 12), row("Economics", "soc", 12),
  ];
}
