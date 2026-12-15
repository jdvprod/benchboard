/** FloorCall on Cloudflare: one Worker, seven addresses.
 *   getfloorcall.com          product page (about.html), legal pages, shared images
 *   app.getfloorcall.com      the coaching app
 *   live.getfloorcall.com     FloorCall Live   (files under /live/)
 *   recruit.getfloorcall.com  FloorCall Recruit (files under /recruit/)
 *   beach.getfloorcall.com    (moved: forwards to the Beach tab in the coaching app, watch links to Live)
 *   academy.getfloorcall.com  (retired: forwards to the drill library in the coaching app)
 *   lessons.getfloorcall.com  (moved: forwards to the Lessons tab in the coaching app, athletes to Live)
 *   getfloorcall.com/motion/  FloorCall Motion (also answers at motion.getfloorcall.com once that address is added)
 * workers.dev and other test addresses work as before: /, /live/, /recruit/ side by side. */
import { calFeed } from "../src/live/calendar.ts";
import { CLOUD_CONFIG } from "../src/cloud/config.ts";
const PAGE = /(\.html|\/)$/;
export default {
  async fetch(req, env) {
    const url = new URL(req.url), host = url.hostname;
    const m = /^(app|live|recruit|beach|academy|lessons|motion|www)\.(.+)$/.exec(host);
    const test = /(^localhost$|^127\.|\.workers\.dev$)/.test(host);
    // a team's schedule as a calendar feed families subscribe to (any address: live.…/cal/CODE.ics)
    const cal = /^\/(?:live\/)?cal\/([^/]+)\.ics$/.exec(url.pathname);
    if (cal) { const live = test ? `${url.origin}/live/` : `https://live.${m ? m[2] : host}/`; return calFeed(decodeURIComponent(cal[1]), CLOUD_CONFIG, live); }
    if (test) return env.ASSETS.fetch(req);
    const apex = m ? m[2] : host, kind = m ? m[1] : "home";
    const go = (sub, path) => Response.redirect(`https://${sub ? sub + "." : ""}${apex}${path}${url.search}`, 301);
    const asset = (path) => env.ASSETS.fetch(new Request(new URL(path, url), req));
    let p = url.pathname;
    if (kind === "www") return go("", p);
    // FloorCall Academy is now the drill library inside the coaching app
    if (kind === "academy" || p === "/academy" || p.startsWith("/academy/")) return Response.redirect(`https://app.${apex}/#/practice/library`, 301);
    // old links: getfloorcall.com/live/… and /recruit/… now live on their own addresses
    for (const s of ["live", "recruit", "beach", "lessons"]) if (kind !== s && (p === "/" + s || p.startsWith("/" + s + "/"))) return go(s, p.slice(s.length + 1) || "/");
    if (kind === "live" || kind === "recruit" || kind === "beach" || kind === "lessons" || kind === "motion") {
      if (p.startsWith("/" + kind + "/")) p = p.slice(kind.length + 1);
      const r = await asset("/" + kind + p);
      if (r.status !== 404) return r;
      if (PAGE.test(p)) return go("", p); // legal pages and the product page live on the main address
      return asset(p); // shared icons and images
    }
    if (kind === "app") {
      if (p === "/" || p === "/index.html") return asset("/");
      if (PAGE.test(p)) return go("", p);
      return asset(p);
    }
    // the main address: the product page; the app's own files go to app.
    if (p === "/" || p === "/about.html") return asset("/about.html");
    if (p === "/index.html") return go("app", "/");
    return asset(p);
  },
};
