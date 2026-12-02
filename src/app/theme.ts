/** Applies the device theme and the team's color to the whole app. */
const hex = (h: string) => { const m = h.replace("#", ""); const n = parseInt(m.length === 3 ? m.split("").map((c) => c + c).join("") : m, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (r: number[]) => "#" + r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const mix = (a: string, b: string, t: number) => { const A = hex(a), B = hex(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
const lum = (h: string) => { const [r, g, b] = hex(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

/** Make sure the color is dark enough to read on white, light enough on black. */
function forLight(c: string) { let x = c; for (let i = 0; i < 8 && lum(x) > 0.2; i++) x = mix(x, "#000000", 0.15); return x; }
function forDark(c: string) { let x = c; for (let i = 0; i < 10 && lum(x) < 0.35; i++) x = mix(x, "#FFFFFF", 0.15); return x; }

export const TEAM_COLORS: [string, string][] = [
  ["#2A78AE", "Columbia blue"], ["#1D3D8F", "Royal blue"], ["#14284B", "Navy"], ["#B3202A", "Red"], ["#7A1F2B", "Maroon"],
  ["#1E7A46", "Green"], ["#5B2A86", "Purple"], ["#C8962E", "Gold"], ["#D9661F", "Orange"], ["#0E7C7B", "Teal"], ["#4B5563", "Gray"],
];

const rgb = (h: string) => hex(h).join(",");
const toHsl = (h: string) => { const [r, g, b] = hex(h).map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l]; const s = d / (1 - Math.abs(2 * l - 1)); const hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(hh * 60 + 360) % 360, s, l]; };
const fromHsl = (h: number, s: number, l: number) => { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return toHex([r + m, g + m, b + m].map((v) => v * 255)); };
/** On a dark screen: brighter but still saturated (maroon becomes a bright red, not pink), just enough to read. */
function forDarkHi(c: string) { const [h, s0, l0] = toHsl(c); const s = s0 < 0.25 ? s0 : Math.max(s0, 0.62); let l = l0, x = fromHsl(h, s, l); for (let i = 0; i < 40 && lum(x) < 0.23; i++) { l = Math.min(0.92, l + 0.02); x = fromHsl(h, s, l); } return x; }
/** The highlight variables for a team color, for both themes. */
export function teamCss(color: string): string {
  const c = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(color) ? color : "#2A78AE";
  const d = forDarkHi(c), l = forLight(c), ink = (x: string) => (lum(x) > 0.18 ? "#0F1828" : "#FFFFFF");
  const dark = `--hi:${d};--hi-ink:${ink(d)};--hi-rgb:${rgb(d)};--hi-hover:${mix(d, "#FFFFFF", 0.18)}`;
  const light = `--hi:${l};--hi-ink:${ink(l)};--hi-rgb:${rgb(l)};--hi-hover:${mix(l, "#000000", 0.12)}`;
  return `:root{${light}}:root[data-theme="dark"]{${dark}}@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${dark}}}`;
}

export function applyTheme(color: string, theme: "system" | "light" | "dark", size: "normal" | "large", hostTheme: string | null) {
  // the coaching app passes light or dark; the public sites pass "system" and follow the device
  const r = document.documentElement;
  if (theme === "system") { if (hostTheme) r.setAttribute("data-theme", hostTheme); else r.removeAttribute("data-theme"); }
  else r.setAttribute("data-theme", theme);
  document.body.classList.toggle("big", size === "large");
  // The team's color is the highlight: the scoreboard, the main button, the current page, the glow. It's lifted on dark
  // screens and deepened on light ones until it reads, and button text flips between dark and white to stay legible.
  const css = teamCss(color || "#2A78AE");
  let el = document.getElementById("team-theme");
  if (!el) { el = document.createElement("style"); el.id = "team-theme"; document.head.appendChild(el); }
  el.textContent = css;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0A0A0B");
}
