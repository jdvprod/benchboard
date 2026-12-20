/** A scoreboard for any game (pickup, practice, a match with no stats): rally scoring, sets to 25 with the deciding set
 * to 15, win by two, best of 3 or 5 (or one set), the first serve alternating each set. Pure, so it's unit tested. */
export interface QS {
  a: string; b: string; best: 1 | 3 | 5; to: number; last: number;
  sets: [number, number][]; cur: [number, number]; serve: 0 | 1; first: 0 | 1;
  /** timeouts taken this set */
  to_: [number, number];
}
export const newQS = (o: Partial<Pick<QS, "a" | "b" | "best" | "to" | "last">> = {}): QS => ({ a: o.a || "Home", b: o.b || "Away", best: o.best || 3, to: o.to || 25, last: o.last || 15, sets: [], cur: [0, 0], serve: 0, first: 0, to_: [0, 0] });

export const won = (s: QS): [number, number] => s.sets.reduce<[number, number]>((w, x) => (x[0] > x[1] ? [w[0] + 1, w[1]] : [w[0], w[1] + 1]), [0, 0]);
export const need = (s: QS) => Math.ceil(s.best / 2);
export const deciding = (s: QS) => s.best > 1 && s.sets.length === s.best - 1;
export const target = (s: QS) => (deciding(s) ? s.last : s.to);
export const matchOver = (s: QS) => { const w = won(s); return w[0] >= need(s) || w[1] >= need(s); };
/** the side that just won the set on screen, if it's over */
export function setWinner(s: QS): 0 | 1 | null {
  const t = target(s), [x, y] = s.cur;
  if (x >= t && x - y >= 2) return 0; if (y >= t && y - x >= 2) return 1; return null;
}
/** set point or match point for a side, for the banner */
export function pointFor(s: QS): { side: 0 | 1; kind: "set" | "match" } | null {
  if (setWinner(s) != null) return null;
  const t = target(s);
  for (const side of [0, 1] as const) {
    const me = s.cur[side], them = s.cur[1 - side];
    if (me + 1 >= t && me + 1 - them >= 2) return { side, kind: won(s)[side] + 1 >= need(s) ? "match" : "set" };
  }
  return null;
}
export function point(s: QS, side: 0 | 1): QS {
  if (setWinner(s) != null || matchOver(s)) return s;
  const cur: [number, number] = [...s.cur]; cur[side]++;
  return { ...s, cur, serve: side };
}
export function minus(s: QS, side: 0 | 1): QS {
  if (s.cur[side] <= 0) return s; const cur: [number, number] = [...s.cur]; cur[side]--; return { ...s, cur };
}
export function timeout(s: QS, side: 0 | 1): QS {
  if (s.to_[side] >= 2) return s; const t: [number, number] = [...s.to_]; t[side]++; return { ...s, to_: t };
}
/** after a set ends: record it and start the next one, the other side serving first */
export function nextSet(s: QS): QS {
  if (setWinner(s) == null || matchOver(s)) return s;
  const first = (1 - s.first) as 0 | 1;
  return { ...s, sets: [...s.sets, s.cur], cur: [0, 0], first, serve: first, to_: [0, 0] };
}
/** the result line, e.g. "Home 2-1 (25-21, 22-25, 15-12)" */
export function resultLine(s: QS): string {
  const all = setWinner(s) != null && !s.sets.includes(s.cur) ? [...s.sets, s.cur] : s.sets, w = all.reduce((a, x) => (x[0] > x[1] ? [a[0] + 1, a[1]] : [a[0], a[1] + 1]), [0, 0]);
  const lead = w[0] >= w[1] ? s.a : s.b;
  return `${lead} ${Math.max(w[0], w[1])}-${Math.min(w[0], w[1])}${all.length ? ` (${all.map((x) => x.join("-")).join(", ")})` : ""}`;
}
