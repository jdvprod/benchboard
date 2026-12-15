/** A team's games, tournament games and practices as calendar events. Pure, so the Live page (download) and the
 *  calendar feed served by the Worker (subscribe: phones re-check it and pick up time and court changes) share one list. */
import { CalItem, icsFile } from "../lib/ics";
import type { SeasonData } from "./data";

type T = (s: string, v?: Record<string, string | number>) => string;
const plain: T = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k] ?? ""));
const addDays = (iso: string, n: number) => { const x = new Date(iso + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** `from`: the first day to include (the download starts today; the feed keeps the last two weeks so recent games stay put). */
export function teamCalendar(d: SeasonData, page: string, from: string, t: T = plain): CalItem[] {
  const team = d.team?.name || "Team", items: CalItem[] = [];
  for (const x of d.team?.schedule || []) if (x.date >= from) items.push({ uid: "s-" + x.id, date: x.date, time: x.time, title: `${team} ${x.site === "away" ? "at" : "vs"} ${x.opp}`, where: x.event || undefined, note: page });
  for (const tn of d.team?.tournaments || []) {
    if ((tn.end || tn.start) < from) continue;
    const ours = tn.games.filter((g) => g.stage !== "work");
    if (!ours.length) { items.push({ uid: "t-" + tn.id, date: tn.start, title: `${team} · ${tn.name}`, where: tn.site, note: page }); continue; }
    for (const g of ours) {
      const day = g.day || tn.start;
      if (day < from) continue;
      items.push({ uid: "g-" + g.id, date: day, time: g.time, title: `${team} vs ${g.opp || t("TBD")} · ${tn.name}`, where: [tn.site, g.court ? t("Court {n}", { n: g.court }) : ""].filter(Boolean).join(" · ") || undefined, note: page, minutes: 60 });
    }
  }
  for (const p of d.practices || []) if (p.date >= from) items.push({ uid: "p-" + p.id, date: p.date, time: p.start, title: `${team} ${t("practice")}${p.title && !/^practice$/i.test(p.title) ? ": " + p.title : ""}`, note: page });
  return items.sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
}

/** The feed's address for a team code on this site. `webcal:` opens the phone's "subscribe" sheet. */
export const feedPath = (code: string) => `/cal/${encodeURIComponent(code)}.ics`;
export const CODE_RE = /^[A-Za-z0-9_-]{4,40}$/;

/** Served by the Worker at /cal/CODE.ics. Reads the team through the public season_view (the same data the Live page shows)
 *  and answers with a calendar. Unknown codes get a 404 so a calendar app stops asking. */
export async function calFeed(code: string, cfg: { url: string; key: string }, live: string, fetcher: typeof fetch = fetch, now = new Date()): Promise<Response> {
  if (!CODE_RE.test(code)) return new Response("Not found", { status: 404 });
  let d: SeasonData | null = null;
  try {
    const r = await fetcher(`${cfg.url}/rest/v1/rpc/season_view`, { method: "POST", headers: { apikey: cfg.key, "content-type": "application/json" }, body: JSON.stringify({ share: code }) });
    if (r.ok) d = await r.json();
  } catch { /* fall through */ }
  if (!d) return new Response("The calendar couldn't load right now. Your calendar app will try again.", { status: 503, headers: { "retry-after": "600" } });
  if (!d.team) return new Response("Not found", { status: 404 });
  const today = now.toISOString().slice(0, 10);
  const body = icsFile(`${d.team.name} (FloorCall)`, teamCalendar(d, `${live}#/t/${code}`, addDays(today, -14)), now)
    .replace("METHOD:PUBLISH\r\n", "METHOD:PUBLISH\r\nREFRESH-INTERVAL;VALUE=DURATION:PT1H\r\nX-PUBLISHED-TTL:PT1H\r\n");
  return new Response(body, { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "public, max-age=900", "content-disposition": `inline; filename="schedule.ics"` } });
}
