/** Hash routes: #/home, #/track, #/stats, #/player/<id> ... (hash routing works on any static host). The app opens to Home. */
import { useEffect, useState } from "react";

export type Route = { page: string; id?: string };
export function parse(hash = location.hash): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  return { page: parts[0] || "home", id: parts[1] ? decodeURIComponent(parts[1]) : undefined };
}
export function go(page: string, id?: string) {
  const h = "#/" + page + (id ? "/" + encodeURIComponent(id) : "");
  if (location.hash !== h) location.hash = h; else window.dispatchEvent(new HashChangeEvent("hashchange"));
  window.scrollTo({ top: 0 });
}
/** A tapped link to another screen (the tab bar, "See all" links) opens it at the top, like go() does. The browser's own
 * back and forward still put you back where you were. */
let linkAt = 0;
if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => { const a = (e.target as Element | null)?.closest?.("a[href^='#/']"); if (a && !(e as MouseEvent).defaultPrevented) linkAt = Date.now(); }, true);
  window.addEventListener("hashchange", () => { if (Date.now() - linkAt < 1500) { linkAt = 0; window.scrollTo({ top: 0 }); } }); // only right after a tap (a link to the page you're on changes nothing)
}
export function useRoute(): Route {
  const [r, setR] = useState(parse());
  useEffect(() => { const f = () => setR(parse()); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);
  return r;
}
