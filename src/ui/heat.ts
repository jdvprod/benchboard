/** A true heat map: every ball spot spreads a soft Gaussian blob, the blobs add up, and the total is coloured on a
 * thermal ramp (cool blue for a few balls, through cyan and yellow, to red where they pile up). Pure, so the grid and
 * the colours are unit tested; `heatImage` paints it to a PNG for the court SVG. Units are court meters. */

export interface HeatGrid { w: number; h: number; v: Float32Array; max: number }

/** Density on a grid of `cell`-meter squares covering [x0,x1]×[y0,y1]. `sigma` is the spread of one ball in meters. */
export function heatGrid(pts: [number, number][], x0: number, y0: number, x1: number, y1: number, cell = 0.15, sigma = 0.75): HeatGrid {
  const w = Math.max(1, Math.round((x1 - x0) / cell)), h = Math.max(1, Math.round((y1 - y0) / cell));
  const v = new Float32Array(w * h), r = Math.ceil((3 * sigma) / cell), k = -1 / (2 * sigma * sigma);
  for (const [px, py] of pts) {
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    const cx = Math.floor((px - x0) / cell), cy = Math.floor((py - y0) / cell);
    for (let j = Math.max(0, cy - r); j <= Math.min(h - 1, cy + r); j++) {
      const dy = y0 + (j + 0.5) * cell - py;
      for (let i = Math.max(0, cx - r); i <= Math.min(w - 1, cx + r); i++) {
        const dx = x0 + (i + 0.5) * cell - px;
        v[j * w + i] += Math.exp((dx * dx + dy * dy) * k);
      }
    }
  }
  let max = 0; for (let i = 0; i < v.length; i++) if (v[i] > max) max = v[i];
  return { w, h, v, max };
}

/** Thermal ramp stops: [t, r, g, b, alpha]. Nothing below a faint floor, so empty court stays clean. */
const STOPS: [number, number, number, number, number][] = [
  [0, 30, 60, 200, 0],
  [0.08, 40, 90, 230, 0.32],
  [0.3, 40, 190, 255, 0.55],
  [0.55, 120, 240, 160, 0.68],
  [0.72, 255, 225, 70, 0.78],
  [0.87, 255, 140, 40, 0.85],
  [1, 255, 55, 55, 0.9],
];

/** Colour for a density share t (0…1) as [r, g, b, a] with a in 0…1. */
export function heatColor(t: number): [number, number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  if (x <= 0.02) return [0, 0, 0, 0];
  for (let i = 1; i < STOPS.length; i++) {
    const a = STOPS[i - 1], b = STOPS[i];
    if (x <= b[0]) { const f = (x - a[0]) / (b[0] - a[0]); return [0, 1, 2, 3].map((c) => +(a[c + 1] + (b[c + 1] - a[c + 1]) * f).toFixed(3)) as [number, number, number, number]; }
  }
  const l = STOPS[STOPS.length - 1]; return [l[1], l[2], l[3], l[4]];
}

/** The CSS gradient for a "fewer → more" legend, matching the ramp. */
export const HEAT_LEGEND = `linear-gradient(90deg,${STOPS.slice(1).map(([t, r, g, b]) => `rgb(${r},${g},${b}) ${Math.round(t * 100)}%`).join(",")})`;

/** Paints the grid to a PNG data URL (browser only). Null when there's nothing to show. */
export function heatImage(g: HeatGrid): string | null {
  if (!g.max || typeof document === "undefined") return null;
  const c = document.createElement("canvas"); c.width = g.w; c.height = g.h;
  const x = c.getContext("2d"); if (!x) return null;
  const img = x.createImageData(g.w, g.h);
  for (let i = 0; i < g.v.length; i++) {
    const [r, gg, b, a] = heatColor(g.v[i] / g.max);
    img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = Math.round(a * 255);
  }
  x.putImageData(img, 0, 0);
  try { return c.toDataURL("image/png"); } catch { return null; }
}
