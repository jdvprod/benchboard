/** FloorCall Motion: the motion lab as its own site (getfloorcall.com/motion). Film a rep and see the mechanics, film play
 * from a tripod for distance and jumps, or count jumps with a sensor. Pose finding runs on this device. Signed in, your
 * teams come down from the cloud so a rep can be saved to a player; without an account it still analyzes, it just doesn't save.
 * The coach app keeps its own Motion tab too (the film room hands clips straight to it). */
import "../styles/app.css";
import "../ui/sitebar.css";
import { createRoot } from "react-dom/client";
import { watchErrors } from "../app/errors";
import { applyTheme } from "../app/theme";
import { init, liveTeams, setPrefs, state, team, useVersion } from "../data/store";
import { restoreTeams, startSync } from "../cloud/sync";
import { consumeAuthRedirect, currentUser } from "../cloud/client";
import { SiteSwitch } from "../ui/SiteSwitch";
import { AccountButton } from "../cloud/AccountPanel";
import { MotionPage } from "../features/motion/MotionPage";
import { ClipCheck } from "../features/motion/ClipCheck";
import { contactUrl } from "../cloud/links";
import { Toast } from "../ui/kit";

function MotionSite() {
  useVersion();
  const teams = liveTeams(), t = team();
  return <div className="msite">
    <header className="ms-top"><a className="ms-brand" href="#/"><img className="brandmark" src="../brand/mark-black.png" alt="" width="26" height="26" /><b>FloorCall</b><span>Motion</span></a><SiteSwitch here="motion" /><AccountButton from="motion" /></header>
    <main className="ms-main">
      <div className="ms-intro">
        <h1>See the swing, not just the stat</h1>
        <p>Film one rep for jump height, arm speed and timing, film a stretch of play for distance and jumps, or count every jump with a sensor. The video stays on your phone.</p>
        {state.ready && (teams.length > 0
          ? <label className="ms-team"><span>Save reps to</span><select className="input" value={t?.id || ""} onChange={(e) => setPrefs({ teamId: e.target.value || null })}>
              <option value="">Don't save (just analyze)</option>{teams.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
          : <p className="small muted">{currentUser() ? "No teams on this account yet. Make one in the coach app to save reps to players." : "Analyze without an account. Sign in (top right) to save reps to your players."}</p>)}
      </div>
      {state.ready ? <MotionPage /> : <p className="muted">Loading…</p>}
      {state.ready && <ClipCheck />}
    </main>
    <footer className="ms-foot">Pose finding runs on this device; only the numbers are saved. <a href="../legal/privacy.html">Privacy</a> · <a href="../legal/terms.html">Terms</a> · <a href={contactUrl("motion")}>Help</a></footer>
    <Toast />
  </div>;
}

watchErrors();
applyTheme("#1F6FA8", "light", "normal", "light");
consumeAuthRedirect().finally(() => {
  createRoot(document.getElementById("root")!).render(<MotionSite />);
  init().then(() => { startSync(); if (currentUser()) restoreTeams().catch(() => {}); });
});
