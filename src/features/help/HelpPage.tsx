/**
 * Quick guides (#/help): short, step-by-step answers to "how do I…", written against the screens as they are.
 * Searchable, linkable (#/help/<id>), and each guide ends with a button to the screen it's about.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { go } from "../../app/router";

export interface Guide { id: string; title: string; when: string; steps: string[]; to?: [string, string]; words?: string }

export const GUIDES: Guide[] = [
  { id: "first-match", title: "Track your first match", when: "Game day, five minutes before first serve.",
    steps: [
      "Add your roster on the Team tab. Pasting a list (number, name, position, one per line) is fastest.",
      "Set your starting six on the Lineup tab and save it as the starting lineup, so rotations and servers follow along on their own.",
      "On Track, type the opponent and press Start (we serve first, or they serve first).",
      "Each play: tap the player, then what they did. Serve buttons go to whoever is serving, so you don't need to pick the server.",
      "Their points: Their error, Their kill, Their ace and Their point work without picking a player. On a phone they stay at the bottom of the screen.",
      "Subs: drag a bench player onto a court player, or use Sub. When a defensive specialist rotates to the front row, FloorCall offers to bring back the player they replaced.",
      "Mistake? Undo takes back your last entry. Tap a play under Recent to change the player, and Fix score corrects the score.",
    ], to: ["track", "Go to Track"], words: "start game tap stats score" },
  { id: "faster", title: "Stat faster: keyboard, voice and swipes", when: "When rallies get long and two taps feel slow.",
    steps: [
      "Swipes: turn on Swipe shortcuts in Settings. Swipe a player on the court up for an attack attempt, down for a dig. You get an Undo right after.",
      "Keyboard: turn on Type-in stat codes in Settings. 7k is #7 kill, 12ace is #12 ace, 4p3 is #4 passed a 3, 3cv is #3 block cover, ok11 is their #11 kill. Several on one line work too.",
      "Voice: with type-in codes on, tap the microphone and say plays like \"seven kill\" or \"their error\".",
      "On a laptop, type a jersey number then a letter (7 then k is a kill, 3 then c a block cover); press ? on the Track screen for every shortcut.",
    ], to: ["settings", "Open Settings"], words: "speed quick codes shortcuts gestures microphone" },
  { id: "bench", title: "Live stats on the bench for the other coaches", when: "One person stats, the staff watches the numbers.",
    steps: [
      "Sign in and turn on cloud sync on the Team tab, then use Invite a coach. Each coach signs in on their own phone or iPad with that code.",
      "The person keeping stats uses Track as usual.",
      "Everyone else opens Bench (under More). It shows the score, alerts like a struggling passer or a hot hitter, and the cards each coach picks, refreshed every few seconds.",
      "No Wi-Fi in the gym? On Track, open No internet? Link phones directly to connect phones without the internet.",
    ], to: ["bench", "Open Bench"], words: "ipad assistant staff share sync multiple devices volleystation" },
  { id: "helper", title: "Let a parent or player keep stats for you", when: "You want to coach, not tap.",
    steps: [
      "On Track during a match, open Tracking and press Make helper link.",
      "Text the link to the helper. What they enter goes straight into your match, and you can still fix anything.",
      "Stop the link from the same place when the match ends.",
    ], to: ["track", "Go to Track"], words: "volunteer parent helper link" },
  { id: "families", title: "Families follow along live, free", when: "Parents ask \"what's the score?\" from the parking lot.",
    steps: [
      "Turn on cloud sync on the Team tab.",
      "Open Live (under More) to see what families see and to copy your team's link.",
      "Share the link once. Families get every match live, the box score and the season, free. Notes and announcements go one way, from you to them.",
    ], to: ["live", "Open Live"], words: "parents gamecast share link fans" },
  { id: "after", title: "After the match: reports, MaxPreps and spreadsheets", when: "The drive home.",
    steps: [
      "Stats shows the match, any set, the tournament or the whole season. Overview has the numbers that decided it, and Self-scout shows what an opponent would see.",
      "Match report writes up what decided the match, standouts and practice priorities.",
      "MaxPreps sheet saves a file to open next to MaxPreps' stat entry. Download spreadsheet gives every number in Excel.",
      "DataVolley file saves the match as a .dvw scouting file that DataVolley and VolleyStation open, with film times if the match has film. College staffs often ask for one.",
      "On phones, the share and export buttons sit in one row under Stats: swipe it sideways to see them all.",
    ], to: ["stats", "Go to Stats"], words: "export excel maxpreps report recap graphic datavolley volleystation dvw college scout file" },
  { id: "film", title: "Turn game film into stats and clips", when: "You have video from a phone, a camera or Hudl.",
    steps: [
      "Film Room: choose the game video, type the opponent and press Start. FloorCall finds every rally from the whistle and skips the dead time.",
      "Tap stats as you watch, like a live match. Each stat becomes a clip.",
      "Search all your film with plain words: \"Maya's kills vs Buchanan\", \"aces in the last 3 matches\", \"hits off a bad pass\", \"back row kills\".",
      "Scouting another team? Use their film or a DataVolley file in Film Room, and it shows on Matchup.",
    ], to: ["film", "Open Film Room"], words: "video hudl clips highlights search datavolley volleymetrics" },
  { id: "scout", title: "Scout the next opponent", when: "The night before.",
    steps: [
      "Add your schedule on Matchup (paste it, or add matches one by one).",
      "Pick the opponent at the top of Matchup for last time's result, their best hitters and where they hit, and any film or DataVolley scouting.",
      "During the match, Bench and Coach flags on Track point out what's changing.",
    ], to: ["matchup", "Open Matchup"], words: "opponent scouting report game plan" },
  { id: "playbook", title: "Show players where to go", when: "New rotation, new play, or a player who keeps ending up in the wrong spot.",
    steps: [
      "Court › Playbook: save a play, then tick Share with the team on FloorCall Live. Drawing boards and Formations each have their own share box.",
      "Players and families sign in on your team's Live page and open Plays. They pick their position (Setter, Outside, Middle…) and that player is highlighted on every play and in every rotation, with where they go after the serve.",
      "It's read only: they can't add or change plays. They can tap a few set requests, like \"Walk us through it\" or \"A drill for passing\". Those show up on your Home and Court pages; there's no free text and no reply thread.",
    ], to: ["court", "Open Court"], words: "plays formations rotations drawing board share players position highlight request" },
  { id: "practice", title: "Plan and run practice", when: "Before practice, and on the gym floor.",
    steps: [
      "Practice: build a plan from blocks (warm-up, serve receive, attacking…) with minutes for each. The total and end time update as you go.",
      "Your stats suggest what to work on: weak passing, a rotation that can't side out, missed serves.",
      "Press Run practice for a big timer that keeps the screen on, with Next, Back and +1 min.",
    ], to: ["practice", "Open Practice"], words: "drills timer plan" },
  { id: "offline", title: "No Wi-Fi in the gym", when: "Most gyms, honestly.",
    steps: [
      "FloorCall keeps working without the internet. Everything you track is saved on the device.",
      "It syncs on its own when the connection comes back.",
      "To share live with a second phone and no internet, use No internet? Link phones directly on Track.",
      "Battery died and you kept it on paper? On the Team tab, Import stats from another app has Type in a box score: each player's totals and the set scores, and it counts in the season. Print a blank sheet from there before the match for a backup clipboard.",
    ], to: ["track", "Go to Track"], words: "offline internet sync connection paper battery box score scorebook" },
];

export function HelpPage({ id }: { id?: string }) {
  const [q, setQ] = useState("");
  useEffect(() => { if (id) { setQ(""); document.getElementById("guide-" + id)?.scrollIntoView({ block: "start" }); } }, [id]); // a link to one guide shows it, whatever was searched before
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return GUIDES;
    return GUIDES.filter((g) => { const hay = (g.title + " " + g.when + " " + g.steps.join(" ") + " " + (g.words || "")).toLowerCase(); return words.every((w) => hay.includes(w)); });
  }, [q]);
  return <div className="page">
    <div className="pagehead"><h1>Quick guides</h1></div>
    <p className="muted" style={{ marginTop: -4 }}>Short answers to "how do I…". Every guide ends with a button to the screen it's about.</p>
    <input className="input help-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the guides: maxpreps, swipe, parents…" aria-label="Search the guides" />
    {!shown.length && <p className="muted">No guide matches that. Try one word, like "film" or "export", or ask us from Settings → Help and feedback.</p>}
    <div className="help-list">{shown.map((g) => <details key={g.id} id={"guide-" + g.id} className="card help-g" open={id === g.id || (!!q && shown.length <= 2)}>
      <summary><b>{g.title}</b><span className="small muted">{g.when}</span></summary>
      <ol className="help-steps">{g.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      {g.to && <button className="btn sm" onClick={() => go(g.to![0])}>{g.to[1]}</button>}
    </details>)}</div>
  </div>;
}

/** For the Card-based screens that want one guide's link. */
export function GuideLink({ id, children }: { id: string; children?: ReactNode }) {
  return <a className="guide-link" href={"#/help/" + id}>{children || "How this works"}</a>;
}
