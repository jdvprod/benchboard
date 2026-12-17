/** Free full access ends with 2026. One place for the date, the line coaches see on Home and the sign-in screen. */
import { useState } from "react";
import { placeUrl } from "../cloud/links";

export const FREE_UNTIL = "2027-01-01"; // the first day of paid plans
const KEY = "bs-free-note";
export const daysLeft = (today = new Date()) => Math.ceil((new Date(FREE_UNTIL + "T00:00:00").getTime() - today.getTime()) / 86400000);
export const freeNow = (today = new Date()) => daysLeft(today) > 0;

/** On Home for coaches: dismissible, and back for the last two weeks. */
export function FreeUntilNote() {
  const left = daysLeft();
  const [hid, setHid] = useState(() => { try { const d = localStorage.getItem(KEY); return !!d && (left > 14 || +d <= 14); } catch { return false; } });
  if (left <= 0 || hid) return null;
  return <div className="free-note" role="note">
    <p><b>Free full access through December 31, 2026{left <= 14 ? ` (${left} day${left === 1 ? "" : "s"} left)` : ""}.</b> From January 1, teams choose a plan to keep every feature. The Free plan and FloorCall Live stay free, and nothing is charged unless you pick a plan.</p>
    <div className="row"><a className="btn sm" href={placeUrl("home").replace(/about\.html$/, "").replace(/\/?$/, "/") + "pricing.html"} target="_blank" rel="noopener">See plans</a>
      <button className="btn sm ghost" onClick={() => { try { localStorage.setItem(KEY, String(left)); } catch { /* private mode */ } setHid(true); }}>Got it</button></div>
  </div>;
}
