/** Runs a play: a clock from 0 to 1 that can play, pause, scrub and change speed, plus the six figures and the ball
 * at any moment. Shared by the coach's playbook and the team's plays on FloorCall Live. */
import { useEffect, useRef, useState } from "react";
import type { Play } from "../sports/volleyball/playbook";
import { ballAt, playSeconds, routePts, spotAt, timed } from "../sports/volleyball/playMotion";
import type { Peg } from "./Court3D";

export function usePlayClock(play: Play | null) {
  const [k, setK] = useState(0), [playing, setPlaying] = useState(false), [speed, setSpeed] = useState(1);
  const raf = useRef(0), kRef = useRef(0);
  kRef.current = k;
  useEffect(() => {
    if (!playing || !play) return;
    const secs = playSeconds(play) / speed; let last = performance.now();
    const step = (now: number) => {
      const nk = Math.min(1, kRef.current + (now - last) / 1000 / secs); last = now; setK(nk);
      if (nk >= 1) { setPlaying(false); return; }
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, speed, play]);
  const reset = () => { setPlaying(false); setK(0); };
  return {
    k, playing, speed, setSpeed, reset,
    run: () => { if (kRef.current >= 1) setK(0); setPlaying(true); },
    pause: () => setPlaying(false),
    seek: (v: number) => { setPlaying(false); setK(Math.max(0, Math.min(1, v))); },
  };
}

/** The six as figures at time k. At k = 0 (and not playing) routes are drawn; once it moves, they're hidden. */
export function pegsAt(play: Play, k: number, showRoutes: boolean): Peg[] {
  const tl = timed(play), secs = playSeconds(play);
  return play.spots.map((s) => {
    const q = spotAt(s, k, tl), before = spotAt(s, Math.max(0, k - 0.02), tl), speed = Math.hypot(q.x - before.x, q.y - before.y);
    return {
      num: s.r, name: s.name, lib: s.lib, x: q.x, y: q.y, z: q.z,
      stride: q.moving && q.z < 0.02 && speed > 0.01 ? (k * secs * 19) % (Math.PI * 2) : null,
      to: showRoutes && !s.keys?.length ? s.to : null, via: s.via,
      route: showRoutes && s.keys?.length ? routePts(s, tl) : null,
    };
  });
}

export const ballFor = (play: Play, k: number) => ballAt(play, k);
export const hasMotion = (play: Play) => timed(play) || play.spots.some((s) => s.to);
