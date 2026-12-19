/** Ctrl/Cmd+K (or /): jump anywhere. Pages, players, matches, opponents, tournaments and settings. */
import { useEffect, useMemo, useRef, useState } from "react";
import { matchesOf, opponentsOf, team, teamPlayers } from "../data/store";
import { setUi } from "./ui";
import { go } from "./router";
import { Hit, search } from "./search";
import { COACH_ONLY, isViewer } from "./viewAs";

const PAGES: [string, string, string?][] = [
  ["home", "Home"], ["track", "Track a match", "stats live score"], ["stats", "Stats", "numbers hitting passing serving"], ["calendar", "Calendar", "schedule"],
  ["lineup", "Lineup", "rotation"], ["formations", "Formations", "serve receive"], ["matchup", "Matchup", "scouting opponent prediction"], ["practice", "Practice", "drills plan challenges"],
  ["court", "Court", "whiteboard"], ["notes", "Notes", "messages players"], ["team", "Team", "roster players"], ["film", "Film", "video clips highlights"], ["motion", "Motion", "jumps sensors"],
  ["live", "Live", "families gamecast share"], ["beach", "Beach"], ["lessons", "Lessons", "private trainer"], ["tryouts", "Tryouts", "evaluations"], ["club", "Club", "teams directors"],
  ["archive", "Archive", "old teams"], ["account", "Account", "sign in email password"], ["settings", "Settings", "preferences"], ["help", "Quick guides", "help how to tutorial"],
];
const SETTINGS: [string, string][] = [["Setup check", "settings"], ["Plans and billing", "settings"], ["Theme and text size", "settings"], ["Import stats from another app", "team"], ["Export to MaxPreps", "stats"], ["New tournament", "tournament/new"]];

export function QuickSearch() {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [i, setI] = useState(0);
  const input = useRef<HTMLInputElement>(null), back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName || "") || (e.target as HTMLElement)?.isContentEditable;
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) { e.preventDefault(); show(); }
      else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); show(); }
    };
    const ask = () => show();
    addEventListener("keydown", key); addEventListener("fc-search", ask);
    return () => { removeEventListener("keydown", key); removeEventListener("fc-search", ask); };
  }, []);
  const show = () => { back.current = document.activeElement as HTMLElement; setQ(""); setI(0); setOpen(true); setTimeout(() => input.current?.focus(), 0); };
  const close = () => { setOpen(false); back.current?.focus?.(); };
  const items = useMemo<Hit[]>(() => {
    if (!open) return [];
    const t = team(), viewer = !!t && isViewer(t.id), coachOnly = (to: string) => viewer && COACH_ONLY.includes(to.split("/")[0]);
    // players and families only see the screens they can open
    const out: Hit[] = PAGES.filter(([to]) => !coachOnly(to)).map(([to, label, words]) => ({ kind: "Page", label, to, words }));
    for (const [label, to] of SETTINGS) if (!coachOnly(to) && !(viewer && /tournament|import|maxpreps|billing/i.test(label + to))) out.push({ kind: "Setting", label, to });
    if (!t) return out;
    for (const p of teamPlayers()) out.push({ kind: "Player", label: `#${p.num} ${p.first} ${p.last}`.trim(), sub: p.pos || undefined, to: "player/" + p.id });
    const played = new Map<string, number>();
    for (const m of matchesOf().slice(0, 400)) {
      out.push({ kind: "Match", label: m.kind === "match" ? "vs " + m.opp : m.opp || "Practice", sub: [new Date(m.date + "T12:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }), m.event || "", m.kind !== "match" ? m.kind : ""].filter(Boolean).join(" · "), to: "stats", scope: "m:" + m.id, words: m.date });
      if (m.opp) played.set(m.opp.toLowerCase(), (played.get(m.opp.toLowerCase()) || 0) + 1);
    }
    if (!viewer) for (const o of opponentsOf()) { const n = played.get(o.name.toLowerCase()) || 0; out.push({ kind: "Opponent", label: o.name, sub: n ? `scouting · ${n} ${n === 1 ? "match" : "matches"}` : "scouting", to: "matchup/" + o.id }); }
    if (!viewer) for (const tn of t.tournaments || []) out.push({ kind: "Tournament", label: tn.name, sub: [tn.start, tn.site].filter(Boolean).join(" · "), to: "tournament/" + tn.id });
    return out;
  }, [open]);
  const hits = search(q, items);
  const pick = (h: Hit) => { if (h.scope) setUi({ statsScope: h.scope }); const [page, id] = h.to.split(/\/(.+)/); close(); go(page, id); };
  if (!open) return null;
  return <div className="qs-back" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="qs" role="dialog" aria-modal="true" aria-label="Search FloorCall">
      <input ref={input} autoFocus className="input qs-in" role="combobox" aria-expanded={hits.length > 0} aria-controls="qs-list" aria-activedescendant={hits[i] ? "qs-" + i : undefined} aria-label="Search pages, players, matches, opponents, tournaments" placeholder="Search players, matches, opponents, pages…" value={q}
        onChange={(e) => { setQ(e.target.value); setI(0); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); close(); } else if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, hits.length - 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); } else if (e.key === "Enter" && hits[i]) { e.preventDefault(); pick(hits[i]); } }} />
      {q.trim() ? (hits.length ? <ul id="qs-list" role="listbox" className="qs-list">{hits.map((h, n) => <li key={h.kind + h.to + (h.scope || "") + h.label} id={"qs-" + n} role="option" aria-selected={n === i} className={n === i ? "on" : ""} onMouseEnter={() => setI(n)} onMouseDown={(e) => { e.preventDefault(); pick(h); }}>
        <span className="qs-kind">{h.kind}</span><b>{h.label}</b>{h.sub && <small>{h.sub}</small>}</li>)}</ul>
        : <p className="qs-empty">Nothing matches "{q}".</p>)
        : <p className="qs-empty">Type a name, a number, an opponent or a page. Open this any time with {navigator.platform?.includes("Mac") ? "⌘K" : "Ctrl+K"} or /.</p>}
    </div>
  </div>;
}

/** The sidebar and phone bar button that opens it. */
export const openSearch = () => dispatchEvent(new Event("fc-search"));
