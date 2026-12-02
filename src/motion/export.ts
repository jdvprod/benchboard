/** Files for coaches and sports scientists who want the raw numbers: a spreadsheet of angles and heights, and the
 * TRC (marker positions) and MOT (angles) files that OpenSim, Sports2D and Pose2Sim read. Positions are in meters
 * from the side view: x along the floor from where she started, y up from the floor. */
import type { Analysis, PoseFrame } from "./mechanics";

const MARKERS: [string, number][] = [["Nose", 0], ["LShoulder", 11], ["RShoulder", 12], ["LElbow", 13], ["RElbow", 14], ["LWrist", 15], ["RWrist", 16], ["LIndex", 19], ["RIndex", 20],
  ["LHip", 23], ["RHip", 24], ["LKnee", 25], ["RKnee", 26], ["LAnkle", 27], ["RAnkle", 28], ["LHeel", 29], ["RHeel", 30], ["LBigToe", 31], ["RBigToe", 32]];
const phaseAt = (a: Analysis, i: number) => a.phases.find((p) => p.i === i)?.label || "";
const f = (v: number | null | undefined, d = 3) => (v == null || !Number.isFinite(v) ? "" : v.toFixed(d));

export function anglesCsv(a: Analysis): string {
  const s = a.series!; const rows = ["time_s,knee_deg,hitting_elbow_deg,hip_height_m,hand_height_m,phase"];
  s.t.forEach((t, i) => rows.push([f(t), f(s.knee[i], 1), f(s.elbow[i], 1), f(s.hip[i]), f(s.hand[i]), phaseAt(a, i)].join(",")));
  return rows.join("\n") + "\n";
}

export function trc(frames: PoseFrame[], a: Analysis, name = "rep.trc"): string {
  const sc = a.scale, g = a.ground ?? 0, x0 = (() => { const h = frames[0]?.k[23] || frames[0]?.k[24]; return h ? h[0] : 0; })(), dir = a.dir || 1;
  const n = frames.length, rate = n > 1 ? (n - 1) / (frames[n - 1].t - frames[0].t) : 30;
  const head = [`PathFileType\t4\t(X/Y/Z)\t${name}`, "DataRate\tCameraRate\tNumFrames\tNumMarkers\tUnits\tOrigDataRate\tOrigDataStartFrame\tOrigNumFrames",
    [rate.toFixed(2), rate.toFixed(2), n, MARKERS.length, "m", rate.toFixed(2), 1, n].join("\t"),
    ["Frame#", "Time", ...MARKERS.flatMap(([m]) => [m, "", ""])].join("\t"),
    ["", "", ...MARKERS.flatMap((_, i) => [`X${i + 1}`, `Y${i + 1}`, `Z${i + 1}`])].join("\t")];
  const rows = frames.map((fr, i) => [i + 1, fr.t.toFixed(4), ...MARKERS.flatMap(([, j]) => { const p = fr.k[j]; return p ? [f((p[0] - x0) * sc * dir, 4), f((g - p[1]) * sc, 4), "0"] : ["", "", ""]; })].join("\t"));
  return [...head, "", ...rows].join("\n") + "\n";
}

export function mot(a: Analysis): string {
  const s = a.series!, cols = ["time", "knee_angle", "hitting_elbow_angle", "hip_height", "hand_height"];
  return [`Coordinates`, "version=1", `nRows=${s.t.length}`, `nColumns=${cols.length}`, "inDegrees=yes", "endheader", cols.join("\t"),
    ...s.t.map((t, i) => [f(t, 4), f(s.knee[i], 2), f(s.elbow[i], 2), f(s.hip[i], 4), f(s.hand[i], 4)].join("\t"))].join("\n") + "\n";
}

export function download(text: string, name: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type })), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
