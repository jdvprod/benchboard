/** The old beach.getfloorcall.com address. Beach now lives inside FloorCall: the coach app's Beach tab, with links meant for
 * families and athletes on Live. Old links (including the part after #) are sent to their new home. */
import { placeUrl } from "../cloud/links";
const h = location.hash.replace(/^#\/?/, "");
const parts = h.split("/").filter(Boolean);
// a match someone is scoring, or a shared box score: families open these on Live; anything else is the scorer's own page
location.replace(parts[0] === "live" || parts[0] === "v" ? placeUrl("live", "beach/" + h) : placeUrl("app", "beach" + (parts[0] === "m" ? "/" + h : "")));
