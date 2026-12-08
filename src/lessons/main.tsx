/** The old lessons.getfloorcall.com address. Lessons now lives inside FloorCall: the coach app's Lessons tab, with links meant for
 * families and athletes on Live. Old links (including the part after #) are sent to their new home. */
import { placeUrl } from "../cloud/links";
const h = location.hash.replace(/^#\/?/, "");
const parts = h.split("/").filter(Boolean);
// clinic sign-ups, joining with a code and "my lessons" are for athletes and parents (Live); the rest is the trainer's (coach app)
location.replace(parts[0] === "c" || parts[0] === "join" || parts[0] === "mine" ? placeUrl("live", "lessons/" + h) : placeUrl("app", "lessons" + (h ? "/" + h : "")));
