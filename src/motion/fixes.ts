/** "Fix first", with the moment in the rep where each one shows: the lab's top three things to fix (worst first), each
 * tied to the phase it's seen in, so tapping it jumps the video there. Pure, so it's unit tested. */
import type { Analysis, Metric } from "./mechanics";

export interface Fix { id: string; label: string; cue: string; status: Metric["status"]; phase?: string; t?: number }
const GROUP_PHASE: Record<string, string> = { Approach: "plant", "Arm swing": "draw", Contact: "contact", Landing: "landing" };
const WORDS: [RegExp, string][] = [[/land|knee.?valg|absorb/i, "landing"], [/takeoff|plant|penult|approach|step/i, "takeoff"], [/peak|reach|air/i, "peak"], [/release/i, "release"], [/toss|contact|hand|platform|arm|elbow|wrist|hip|shoulder/i, "contact"]];

export function fixMoments(res: Pick<Analysis, "metrics" | "phases">): Fix[] {
  const graded = res.metrics.filter((m) => m.status !== "info" && m.group !== "Ball");
  const order = [...graded.filter((m) => m.status === "work"), ...graded.filter((m) => m.status === "ok")].slice(0, 3);
  return order.map((m) => {
    const want = (m.group && GROUP_PHASE[m.group]) || WORDS.find(([re]) => re.test(m.id + " " + m.label))?.[1];
    const ph = res.phases.find((p) => p.id === want) || (want === "takeoff" ? res.phases.find((p) => p.id === "plant") : undefined) || res.phases.find((p) => p.id === "contact");
    return { id: m.id, label: m.label, cue: m.cue, status: m.status, ...(ph ? { phase: ph.label, t: ph.t } : {}) };
  });
}
