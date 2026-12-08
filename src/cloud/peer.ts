/** Link phones with no internet: a direct connection between devices on the same local network (one phone's hotspot,
 * or gym Wi-Fi with no internet), set up by scanning QR codes with each phone's own camera.
 *
 *  1. The main phone shows a QR code: a FloorCall link (#/link/…) carrying what's needed to reach it.
 *  2. The other phone scans it with its camera app; FloorCall opens, answers, and shows its own QR code (#/linked/…).
 *  3. The main phone scans that with its camera; it opens in a new tab, which hands the answer to the tab that showed
 *     the first code (same browser, BroadcastChannel). The two phones are now connected directly (WebRTC data channel).
 *
 * Once linked, each phone sends the other the match, the team's roster and every play (event logs), and keeps sending
 * whatever changes. Records merge exactly like cloud sync (newest version wins; each device's log is its own), and a
 * phone that has an account uploads what it received when the internet comes back, so a helper without signal (or
 * without an account) still counts. No server is involved, and nothing leaves the local network. */
import { all, emit, get, hooks, logsOf, team } from "../data/store";
import type { StoreName } from "../data/model";
import { applyRemote } from "./sync";

import { packSig, sdpFromSig, sigFromSdp, unpackSig } from "./peerCode";
export { packSig, unpackSig } from "./peerCode";

/* ---------- the links ---------- */
export type LinkState = "waiting" | "connecting" | "open" | "closed";
export interface Link { s: number; host: boolean; state: LinkState; name: string; pc: RTCPeerConnection; dc: RTCDataChannel | null; sent: Map<string, number>; at: number }
const links: Link[] = [];
const subs = new Set<() => void>();
const ping = () => { for (const f of subs) f(); };
export const onLinks = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const linksNow = () => links.filter((l) => l.state !== "closed");
export const peerSupported = () => typeof RTCPeerConnection !== "undefined";

const baseUrl = () => location.href.split("#")[0];
const gathered = (pc: RTCPeerConnection, ms = 2500) => new Promise<void>((done) => {
  if (pc.iceGatheringState === "complete") return done();
  const t = setTimeout(done, ms); // a phone with several interfaces can take a while; what we have is enough
  pc.addEventListener("icegatheringstatechange", () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); done(); } });
});
const newPc = () => new RTCPeerConnection({ iceServers: [] }); // no internet: no STUN, local addresses only

function wire(l: Link, dc: RTCDataChannel) {
  l.dc = dc;
  dc.onopen = () => { l.state = "open"; l.at = Date.now(); send(l, { k: "hello", name: hooks.who?.() || "Another phone" }); pushAll(l); ping(); };
  dc.onclose = () => { l.state = "closed"; ping(); };
  dc.onmessage = (e) => { try { receive(l, JSON.parse(String(e.data))); } catch { /* a bad message is dropped */ } };
  l.pc.onconnectionstatechange = () => { if (["failed", "closed"].includes(l.pc.connectionState)) { l.state = "closed"; ping(); } };
}

/** Main phone: make a link and its QR URL; the answer comes back through the second tab the camera opens. */
export async function hostLink(): Promise<{ link: Link; url: string }> {
  const s = (crypto.getRandomValues(new Uint32Array(1))[0] >>> 0) || 1;
  const pc = newPc(), l: Link = { s, host: true, state: "waiting", name: "", pc, dc: null, sent: new Map(), at: Date.now() };
  wire(l, pc.createDataChannel("floorcall", { ordered: true }));
  await pc.setLocalDescription(await pc.createOffer()); await gathered(pc);
  const g = sigFromSdp(pc.localDescription!.sdp, s);
  if (!g) { pc.close(); throw new Error("no-local-network"); }
  links.push(l); listen(); ping();
  return { link: l, url: baseUrl() + "#/link/" + packSig(g) };
}
/** Other phone: answer a scanned link; returns the URL for the main phone to scan back. */
export async function joinLink(payload: string): Promise<{ link: Link; url: string }> {
  const g = unpackSig(payload); if (!g) throw new Error("bad-code");
  const pc = newPc(), l: Link = { s: g.s, host: false, state: "connecting", name: "", pc, dc: null, sent: new Map(), at: Date.now() };
  pc.ondatachannel = (e) => wire(l, e.channel);
  await pc.setRemoteDescription({ type: "offer", sdp: sdpFromSig(g, "actpass") });
  await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc);
  const a = sigFromSdp(pc.localDescription!.sdp, g.s);
  if (!a) { pc.close(); throw new Error("no-local-network"); }
  links.push(l); ping();
  return { link: l, url: baseUrl() + "#/linked/" + packSig(a) };
}
/** The tab the camera opened on the main phone: hand the answer to the tab that's waiting for it. */
export function returnAnswer(payload: string): Promise<boolean> {
  const g = unpackSig(payload); if (!g || typeof BroadcastChannel === "undefined") return Promise.resolve(false);
  const ch = new BroadcastChannel("fc-link");
  return new Promise((done) => {
    const t = setTimeout(() => { ch.close(); done(false); }, 2500);
    ch.onmessage = (e) => { if (e.data?.k === "got" && e.data.s === g.s) { clearTimeout(t); ch.close(); done(true); } };
    ch.postMessage({ k: "answer", s: g.s, p: payload });
  });
}
let listening: BroadcastChannel | null = null;
function listen() {
  if (listening || typeof BroadcastChannel === "undefined") return;
  listening = new BroadcastChannel("fc-link");
  listening.onmessage = async (e) => {
    if (e.data?.k !== "answer") return;
    const l = links.find((x) => x.s === e.data.s && x.state === "waiting"); if (!l) return;
    const g = unpackSig(e.data.p); if (!g) return;
    listening!.postMessage({ k: "got", s: g.s });
    l.state = "connecting"; ping();
    try { await l.pc.setRemoteDescription({ type: "answer", sdp: sdpFromSig(g, "active") }); } catch { l.state = "closed"; ping(); }
  };
}
export function unlink(l: Link) { try { l.dc?.close(); l.pc.close(); } catch { /* already gone */ } l.state = "closed"; ping(); }

/* ---------- what travels: the team, its roster and the live match, then every change ---------- */
type Row = { store: StoreName; data: any };
const send = (l: Link, msg: unknown) => { try { if (l.dc?.readyState === "open") l.dc.send(JSON.stringify(msg)); } catch { /* closing */ } };
function rowsToShare(): Row[] {
  const t = team(); if (!t) return [];
  const rows: Row[] = [{ store: "teams", data: t }];
  for (const p of all("players")) if (p.teamId === t.id) rows.push({ store: "players", data: p });
  for (const s of all("seasons")) if (s.teamId === t.id) rows.push({ store: "seasons", data: s });
  const m = get("matches", t.currentMatchId);
  if (m) { rows.push({ store: "matches", data: m }); for (const lg of logsOf(m.id)) rows.push({ store: "logs", data: lg }); }
  return rows;
}
/** Send what this link hasn't seen yet (or has an older version of). */
function pushAll(l: Link) {
  if (l.state !== "open") return;
  const out = rowsToShare().filter((r) => (r.data._u || 0) > (l.sent.get(r.store + "|" + r.data.id) || 0));
  for (let i = 0; i < out.length; i += 40) send(l, { k: "rows", rows: out.slice(i, i + 40) });
  for (const r of out) l.sent.set(r.store + "|" + r.data.id, r.data._u || 0);
}
function receive(l: Link, msg: any) {
  if (msg?.k === "hello") { l.name = String(msg.name || "Another phone").slice(0, 60); ping(); return; }
  if (msg?.k !== "rows" || !Array.isArray(msg.rows)) return;
  let changed = false;
  for (const r of msg.rows as Row[]) {
    if (!r?.data?.id || !["teams", "players", "seasons", "matches", "logs"].includes(r.store)) continue;
    // the main phone's team, roster and seasons go out to helpers, never the other way: a helper can't change them
    if (l.host && r.store !== "matches" && r.store !== "logs") continue;
    if (r.store === "teams") gotTeam = r.data.id;
    const u = r.data._u || 0;
    l.sent.set(r.store + "|" + r.data.id, Math.max(u, l.sent.get(r.store + "|" + r.data.id) || 0)); // they have it: don't echo
    if (applyRemote({ store: r.store, id: r.data.id, data: r.data, u, deleted: false })) {
      changed = true;
      // this phone uploads what it received once there's internet (a helper may have no signal, or no account)
      const saved = get(r.store, r.data.id); if (saved) hooks.change?.(r.store, saved, false);
    }
  }
  if (!changed) return;
  emit(); // redraw: the score, the box score and who else is tracking
  // pass it along to any other linked phones (the main phone can link several helpers)
  for (const o of links) if (o !== l) pushAll(o);
}
// keep sending changes while linked
let ticking = false;
if (typeof window !== "undefined" && !ticking) { ticking = true; setInterval(() => { for (const l of links) if (l.state === "open") pushAll(l); }, 700); }
/** The team that came over a link (the helper may have had another team open, or none). */
let gotTeam: string | null = null;
export const linkedTeam = () => (gotTeam && get("teams", gotTeam)?.currentMatchId ? gotTeam : null);
