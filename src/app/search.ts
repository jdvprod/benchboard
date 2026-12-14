/** Quick search: one box to jump to a page, a player, a match, an opponent or a tournament. Pure: unit tested. */
export interface Hit { kind: "Page" | "Player" | "Match" | "Opponent" | "Tournament" | "Setting"; label: string; sub?: string; to: string; scope?: string; words?: string }

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9#]+/g, " ").trim();

/** Rank: the whole label starts with it, then a word starts with it, then it's in the label or the extra words.
 *  Every word typed must match somewhere. Players and pages first on ties. */
export function search(q: string, items: Hit[], limit = 12): Hit[] {
  const n = norm(q); if (!n) return [];
  const parts = n.split(" ").filter(Boolean);
  const order: Hit["kind"][] = ["Page", "Player", "Tournament", "Match", "Opponent", "Setting"];
  const scored: [number, Hit][] = [];
  for (const h of items) {
    const l = norm(h.label), all = l + " " + norm((h.sub || "") + " " + (h.words || ""));
    if (!parts.every((p) => all.includes(p))) continue;
    const words = l.split(" ");
    let s = l.startsWith(n) ? 0 : words.some((w) => w.startsWith(parts[0])) ? 1 : l.includes(parts[0]) ? 2 : 3;
    if (l === n) s = -1;
    scored.push([s * 10 + order.indexOf(h.kind), h]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].label.localeCompare(b[1].label)).slice(0, limit).map((x) => x[1]);
}
