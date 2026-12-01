/** Play / pause, a scrubber through the play, and speed, under a 3D court. */
import type { usePlayClock } from "./playClock";

export function PlayBar({ clock, disabled, t = (s: string) => s }: { clock: ReturnType<typeof usePlayClock>; disabled?: boolean; t?: (s: string) => string }) {
  if (disabled) return null;
  return <div className="pb-clock">
    <button className="btn primary sm" onClick={clock.playing ? clock.pause : clock.run}>{t(clock.playing ? "Pause" : clock.k >= 1 ? "Replay" : clock.k > 0 ? "Resume" : "Play")}</button>
    <input type="range" min={0} max={1} step={0.001} value={clock.k} onChange={(e) => clock.seek(+e.target.value)} aria-label={t("Step through the play")} />
    <div className="seg sm" role="group" aria-label={t("Speed")}>{[0.5, 1].map((v) => <button key={v} aria-pressed={clock.speed === v} onClick={() => clock.setSpeed(v)}>{t(v === 1 ? "Full speed" : "Half speed")}</button>)}</div>
    {clock.k > 0 && <button className="btn sm ghost" onClick={clock.reset}>{t("Back to start")}</button>}
  </div>;
}
