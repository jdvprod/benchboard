/** Our rotation against theirs: who wins the rallies in each of the 36 pairings. Their rotation 1 is the one they
 *  started the set in (their serve order turns it, as ours does). Pure: unit tested. */
export interface Cell { w: number; l: number }
export function rotationMatchups(rallies: { rot: number; rotB: number; w: "us" | "them" }[]): { grid: Cell[][]; best?: [number, number, Cell]; worst?: [number, number, Cell] } {
  const grid = Array.from({ length: 6 }, () => Array.from({ length: 6 }, () => ({ w: 0, l: 0 })));
  for (const r of rallies) { if (r.rot < 1 || r.rot > 6 || r.rotB < 1 || r.rotB > 6) continue; const c = grid[r.rot - 1][r.rotB - 1]; if (r.w === "us") c.w++; else c.l++; }
  let best: [number, number, Cell] | undefined, worst: [number, number, Cell] | undefined;
  for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) {
    const c = grid[a][b]; if (c.w + c.l < 6) continue; // too few rallies to say
    const net = c.w - c.l;
    if (!best || net > best[2].w - best[2].l) best = [a + 1, b + 1, c];
    if (!worst || net < worst[2].w - worst[2].l) worst = [a + 1, b + 1, c];
  }
  return { grid, best: best && best[2].w > best[2].l ? best : undefined, worst: worst && worst[2].l > worst[2].w ? worst : undefined };
}
