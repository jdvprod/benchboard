/** Who made each play, from the number on the jersey. The film reader follows each player through a rally, but a box
 * around a player isn't a name. For our side's players who touched the ball, this cuts a couple of close looks at
 * each one (the biggest, clearest moments of their track), lays them out numbered on contact sheets, and asks Claude
 * to read the jersey numbers. A number that matches the roster names every touch in that player's track.
 * Only the cut-out players leave the device, and only when the coach asks. */
import type { Track } from "./tracker";
import type { Half, RallyRead } from "./rally";

export interface Shot { key: string; t: number; box: [number, number, number, number] } // key = "rally:track"
export const TILE_W = 150, TILE_H = 200, COLS = 4, ROWS = 3, PER_SHEET = COLS * ROWS, SHEETS_PER_ASK = 4;

/** Up to `per` looks at each of our players who touched the ball in each rally: the frames where the player is
 * biggest in the picture (closest and standing tallest), at least half a second apart. */
export function shotsFor(rallies: (RallyRead & { tracks: Track[] })[], usOf: (ri: number) => Half, per = 2): Shot[] {
  const out: Shot[] = [];
  rallies.forEach((r, ri) => {
    const us = usOf(ri), ids = [...new Set(r.touches.filter((t) => t.half === us && t.track != null).map((t) => t.track as number))];
    for (const id of ids) {
      const tr = r.tracks.find((x) => x.id === id); if (!tr) continue;
      const pts = tr.pts.filter((p) => !p.guess).slice().sort((a, b) => b.box[3] - a.box[3]);
      const picked: typeof pts = [];
      for (const p of pts) { if (picked.length >= per) break; if (picked.every((q) => Math.abs(q.t - p.t) >= 0.5)) picked.push(p); }
      for (const p of picked) out.push({ key: `${ri}:${id}`, t: p.t, box: p.box });
    }
  });
  return out;
}

/** The number for each player track: what most of its looks read, if any did. Looks that disagree with no majority
 * leave the track unnamed rather than guess. */
export function voteNumbers(shots: Shot[], read: (string | null)[]): Map<string, string> {
  const by = new Map<string, Map<string, number>>();
  shots.forEach((s, i) => { const n = clean(read[i]); if (!n) return; const m = by.get(s.key) || by.set(s.key, new Map()).get(s.key)!; m.set(n, (m.get(n) || 0) + 1); });
  const out = new Map<string, string>();
  for (const [k, m] of by) { const xs = [...m].sort((a, b) => b[1] - a[1]); if (xs.length === 1 || xs[0][1] > xs[1][1]) out.set(k, xs[0][0]); }
  return out;
}
const clean = (x: unknown) => { const s = String(x ?? "").replace(/[^0-9]/g, ""); return s && s.length <= 2 ? String(+s) : ""; };

/** Where each look goes: sheet, then x/y of its tile, and the number printed on the tile (1-based within its ask). */
export function layout(n: number): { sheet: number; x: number; y: number; label: number }[] {
  return Array.from({ length: n }, (_, i) => { const sheet = Math.floor(i / PER_SHEET), k = i % PER_SHEET; return { sheet, x: (k % COLS) * TILE_W, y: Math.floor(k / COLS) * TILE_H, label: (i % (PER_SHEET * SHEETS_PER_ASK)) + 1 }; });
}

export const jerseyPrompt = (count: number, colorHint?: string) =>
  `These contact sheets show ${count} numbered tiles, each a close look at one volleyball player from game film${colorHint ? ` (our team wears ${colorHint})` : ""}. ` +
  `For each tile, read the jersey number printed on the player's shirt or shorts, front or back. If no number is clearly readable (blurred, turned away, covered, too small), give null: a wrong number is worse than none. ` +
  `Reply as JSON: an object from tile number to the jersey number as a string or null, for every tile, like {"1":"7","2":null}.`;

/** Cut the looks out of the video into contact sheets (JPEG, base64) and read them, a few sheets per question.
 * Browser only. `ask` sends the prompt with pictures and gives back the JSON reply. */
export async function readJerseys(v: HTMLVideoElement, shots: Shot[], ask: (prompt: string, images: { media_type: "image/jpeg"; data: string }[]) => Promise<Record<string, unknown>>, o: { onProgress?: (f: number) => void; stop?: () => boolean; seek: (v: HTMLVideoElement, t: number) => Promise<void>; colorHint?: string }): Promise<(string | null)[]> {
  const L = layout(shots.length), sheets: HTMLCanvasElement[] = [];
  const order = shots.map((s, i) => i).sort((a, b) => shots[a].t - shots[b].t); // seek forward through the film once
  for (let n = 0; n < order.length; n++) {
    if (o.stop?.()) break;
    const i = order[n], s = shots[i], at = L[i];
    const c = (sheets[at.sheet] ||= Object.assign(document.createElement("canvas"), { width: COLS * TILE_W, height: ROWS * TILE_H }));
    const g = c.getContext("2d")!;
    await o.seek(v, s.t);
    // the player with a little room around, fit into the tile without stretching
    const [bx, by, bw, bh] = s.box, px = bw * 0.15, py = bh * 0.08;
    const sx = Math.max(0, bx - px), sy = Math.max(0, by - py), sw = Math.min((v.videoWidth || 1920) - sx, bw + 2 * px), sh = Math.min((v.videoHeight || 1080) - sy, bh + 2 * py);
    const k = Math.min(TILE_W / sw, (TILE_H - 4) / sh), dw = sw * k, dh = sh * k;
    g.fillStyle = "#222"; g.fillRect(at.x, at.y, TILE_W, TILE_H);
    try { g.drawImage(v, sx, sy, sw, sh, at.x + (TILE_W - dw) / 2, at.y + (TILE_H - dh) / 2, dw, dh); } catch { /* a frame that can't be drawn stays dark */ }
    g.fillStyle = "#fff"; g.fillRect(at.x, at.y, 30, 22); g.fillStyle = "#000"; g.font = "bold 16px sans-serif"; g.fillText(String(at.label), at.x + 4, at.y + 17);
    g.strokeStyle = "#fff"; g.lineWidth = 2; g.strokeRect(at.x + 1, at.y + 1, TILE_W - 2, TILE_H - 2);
    o.onProgress?.(0.6 * (n + 1) / order.length);
  }
  const out: (string | null)[] = new Array(shots.length).fill(null);
  const asks = Math.ceil(sheets.length / SHEETS_PER_ASK);
  for (let a = 0; a < asks; a++) {
    if (o.stop?.()) break;
    const imgs = sheets.slice(a * SHEETS_PER_ASK, (a + 1) * SHEETS_PER_ASK).map((c) => ({ media_type: "image/jpeg" as const, data: c.toDataURL("image/jpeg", 0.85).split(",")[1] }));
    const first = a * SHEETS_PER_ASK * PER_SHEET, count = Math.min(shots.length - first, SHEETS_PER_ASK * PER_SHEET);
    const reply = await ask(jerseyPrompt(count, o.colorHint), imgs);
    for (let j = 0; j < count; j++) { const x = reply?.[String(j + 1)]; out[first + j] = x == null ? null : String(x); }
    o.onProgress?.(0.6 + 0.4 * (a + 1) / asks);
  }
  return out;
}
