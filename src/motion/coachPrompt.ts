/** The AI coach in the motion lab: answers a player's or coach's technique questions, grounded on the rep just
 * measured (its numbers, targets and what to fix first) and the player's own history. Pure, so it's unit tested. */
import type { Analysis } from "./mechanics";

export interface CoachCtx {
  /** the rep on screen, if any */
  rep?: Pick<Analysis, "skill" | "view" | "hand" | "score" | "jump" | "metrics" | "cues" | "quality"> | null;
  /** position (OH, S, MB…), level (14U club, varsity…) and goals, when known */
  pos?: string; level?: string; goal?: string;
  /** past saved reps of this skill: mechanics score and jump height (m), oldest first */
  past?: { at: string; score: number | null; jump: number | null }[];
  /** drills this lab already suggested for the rep */
  drills?: string[];
}
export const SKILL_WORD: Record<string, string> = { attack: "attack (spike)", serve: "serve", block: "block", set: "set", pass: "pass (forearm)", jump: "jump test" };

export function coachPrompt(ctx: CoachCtx, question: string, history: { q: string; a: string }[] = []): string {
  const L: string[] = [];
  if (ctx.pos || ctx.level || ctx.goal) L.push(`ATHLETE: ${[ctx.pos && "position " + ctx.pos, ctx.level && "level " + ctx.level, ctx.goal && "goal: " + ctx.goal].filter(Boolean).join("; ")}.`);
  const r = ctx.rep;
  if (r) {
    L.push(`REP JUST FILMED: ${SKILL_WORD[r.skill] || r.skill}, ${r.view} view, ${r.hand === "L" ? "left" : "right"} hand.${r.score != null ? ` Mechanics score ${r.score}/100.` : ""}${r.jump != null ? ` Jump ${Math.round(r.jump * 100)} cm (${Math.round(r.jump * 39.37)} in) from hang time.` : ""}${r.quality != null ? ` Tracking quality ${Math.round(r.quality * 100)}%.` : ""}`);
    const ms = r.metrics.filter((m) => m.value != null || m.status !== "info").slice(0, 24);
    if (ms.length) { L.push("MEASURED (label: value | target | status):"); for (const m of ms) L.push(`- ${m.group ? m.group + " / " : ""}${m.label}: ${m.text} | ${m.target || "n/a"} | ${m.status}`); }
    if (r.cues.length) L.push("FIX FIRST (the lab's order): " + r.cues.map((c, i) => `${i + 1}. ${c}`).join(" "));
  } else L.push("No rep on screen: answer from general volleyball coaching knowledge.");
  const past = (ctx.past || []).filter((p) => p.score != null || p.jump != null).slice(-8);
  if (past.length >= 2) L.push("HISTORY (oldest first): " + past.map((p) => `${p.at}${p.score != null ? " score " + p.score : ""}${p.jump != null ? " jump " + Math.round(p.jump * 100) + "cm" : ""}`).join("; "));
  if (ctx.drills?.length) L.push("DRILLS ALREADY SUGGESTED: " + ctx.drills.slice(0, 6).join(", "));
  const convo = history.slice(-4).map((h) => `Q: ${h.q}\nA: ${h.a}`).join("\n\n");
  return `You are a friendly, expert volleyball technique coach inside the FloorCall app. The person asking may be a young athlete, a parent or a coach. Answer in 2-6 short sentences or bullets, plain words, one main cue at a time. When a rep is given, ground the answer in its measured numbers and targets and say which number you mean; never invent measurements. If the numbers can't answer it, say what to film (angle, distance, slow motion) to find out. Give a drill when it helps, with reps or minutes. Keep it to volleyball, training, warm-ups and recovery basics. For pain, injury, dizziness or anything medical, say to stop and talk to a parent, athletic trainer or doctor, and don't diagnose. Be encouraging and never comment on body shape or weight. Don't ask for or repeat personal details. Format: plain sentences, bullets starting with "- ".

${L.join("\n")}
${convo ? `\nEARLIER IN THIS CHAT:\n${convo}\n` : ""}
QUESTION: ${question.trim().slice(0, 500)}`;
}

/** suggested questions for the chat, from the rep (or general ones) */
export function coachStarters(rep: CoachCtx["rep"]): string[] {
  if (!rep) return ["How do I get a higher jump?", "How do I fix a floating serve that goes into the net?", "What should I work on as a beginner passer?", "How do I warm up before a match?"];
  const first = rep.cues[0];
  const out = [first ? "How do I fix the first thing on my list?" : "What should I work on next?", "Which number matters most for my " + (SKILL_WORD[rep.skill] || rep.skill).replace(/ \(.*\)/, "") + "?"];
  if (rep.jump != null) out.push("How can I add a few inches to this jump?");
  out.push("Give me a 15-minute plan I can do on my own.");
  return out;
}
