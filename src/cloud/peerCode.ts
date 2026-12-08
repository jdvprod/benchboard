/** The QR payload for linking phones (see peer.ts): the few SDP fields a WebRTC data channel needs, packed small
 * enough for a QR code (the encoder holds 213 characters; a whole link is about 150). No browser APIs beyond btoa. */
/* ---------- the QR payload: the few SDP fields a data channel needs, packed small ---------- */
export interface Sig { s: number; ufrag: string; pwd: string; fp: Uint8Array; cands: { addr: string; port: number }[] }
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const UUID = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;

export function packSig(g: Sig): string {
  const out: number[] = [1, (g.s >>> 24) & 255, (g.s >>> 16) & 255, (g.s >>> 8) & 255, g.s & 255];
  const str = (t: string) => { const b = new TextEncoder().encode(t); out.push(b.length, ...b); };
  str(g.ufrag); str(g.pwd); out.push(...g.fp);
  const cs = g.cands.slice(0, 2); out.push(cs.length);
  for (const c of cs) {
    const m = UUID.exec(c.addr), v4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(c.addr);
    if (m) { out.push(1); const hex = m.slice(1).join(""); for (let i = 0; i < 32; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16)); }
    else if (v4) out.push(0, +v4[1], +v4[2], +v4[3], +v4[4]);
    else { out.push(2); str(c.addr); }
    out.push((c.port >> 8) & 255, c.port & 255);
  }
  return b64u(Uint8Array.from(out));
}
export function unpackSig(text: string): Sig | null {
  try {
    const b = unb64u(text); let i = 0;
    if (b[i++] !== 1) return null;
    const s = ((b[i++] << 24) | (b[i++] << 16) | (b[i++] << 8) | b[i++]) >>> 0;
    const str = () => { const n = b[i++]; const t = new TextDecoder().decode(b.slice(i, i + n)); i += n; return t; };
    const ufrag = str(), pwd = str(), fp = b.slice(i, i + 32); i += 32;
    const n = b[i++], cands: Sig["cands"] = [];
    for (let k = 0; k < n; k++) {
      const kind = b[i++]; let addr = "";
      if (kind === 1) { const h = [...b.slice(i, i + 16)].map((x) => x.toString(16).padStart(2, "0")).join(""); i += 16; addr = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}.local`; }
      else if (kind === 0) { addr = [b[i], b[i + 1], b[i + 2], b[i + 3]].join("."); i += 4; }
      else addr = str();
      const port = (b[i++] << 8) | b[i++]; cands.push({ addr, port });
    }
    if (!ufrag || !pwd || fp.length !== 32 || i > b.length) return null;
    return { s, ufrag, pwd, fp, cands };
  } catch { return null; }
}

/** The fields we keep from a full SDP. */
export function sigFromSdp(sdp: string, s: number): Sig | null {
  const f = (re: RegExp) => re.exec(sdp)?.[1]?.trim();
  const ufrag = f(/a=ice-ufrag:(\S+)/), pwd = f(/a=ice-pwd:(\S+)/), fph = f(/a=fingerprint:sha-256 ([0-9A-Fa-f:]+)/);
  if (!ufrag || !pwd || !fph) return null;
  const fp = Uint8Array.from(fph.split(":").map((x) => parseInt(x, 16)));
  const cands = [...sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gi)].map((m) => ({ addr: m[1], port: +m[2] }))
    .filter((c) => !c.addr.includes(":")) // IPv6 rarely routes on a hotspot; keep the code small
    .sort((a, b) => Number(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(b.addr)) - Number(/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a.addr)));
  if (!cands.length) return null;
  return { s, ufrag, pwd, fp, cands };
}
/** A full SDP for a data channel, rebuilt from the packed fields. */
export function sdpFromSig(g: Sig, setup: "actpass" | "active"): string {
  const fp = [...g.fp].map((x) => x.toString(16).padStart(2, "0").toUpperCase()).join(":");
  return ["v=0", "o=- " + g.s + " 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "a=group:BUNDLE 0", "a=msid-semantic: WMS",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 0.0.0.0",
    "a=ice-ufrag:" + g.ufrag, "a=ice-pwd:" + g.pwd, "a=fingerprint:sha-256 " + fp, "a=setup:" + setup, "a=mid:0",
    "a=sctp-port:5000", "a=max-message-size:262144",
    ...g.cands.map((c, i) => `a=candidate:${i + 1} 1 udp ${2122260223 - i} ${c.addr} ${c.port} typ host generation 0`),
    "a=end-of-candidates", ""].join("\r\n");
}

