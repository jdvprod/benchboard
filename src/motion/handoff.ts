/** Passing a moment of game film to the motion lab: the film's video, a few seconds around the swing, and a label.
 * The video stays the film room's; the lab doesn't release it when it's done. */
export interface Handoff { src: string; start: number; end: number; label: string }
let pending: Handoff | null = null;
export const setHandoff = (h: Handoff) => { pending = h; };
export const takeHandoff = () => { const h = pending; pending = null; return h; };
