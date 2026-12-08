import { test } from "node:test";
import assert from "node:assert/strict";
import { packSig, sdpFromSig, sigFromSdp, unpackSig } from "../src/cloud/peerCode";

// what Chrome produces for a data channel offer with no STUN server (host candidates hidden behind mDNS names)
const CHROME = [
  "v=0", "o=- 4611731400430051336 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "a=group:BUNDLE 0", "a=extmap-allow-mixed", "a=msid-semantic: WMS",
  "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 0.0.0.0",
  "a=candidate:3120813573 1 udp 2113937151 0c5b4e2e-61d6-4a1b-a2b8-1c9d3e4f5a6b.local 54321 typ host generation 0 network-cost 999",
  "a=candidate:1 1 tcp 1518280447 0c5b4e2e-61d6-4a1b-a2b8-1c9d3e4f5a6b.local 9 typ host tcptype active generation 0",
  "a=ice-ufrag:Kq3f", "a=ice-pwd:x9Lm2Qp8Rt5Vw1Yz7Bc4Df6G", "a=ice-options:trickle",
  "a=fingerprint:sha-256 0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9:0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9",
  "a=setup:actpass", "a=mid:0", "a=sctp-port:5000", "a=max-message-size:262144", ""].join("\r\n");

test("a Chrome offer packs into a short code and back", () => {
  const g = sigFromSdp(CHROME, 0xdeadbeef)!;
  assert.ok(g, "parsed");
  assert.deepEqual(g.cands, [{ addr: "0c5b4e2e-61d6-4a1b-a2b8-1c9d3e4f5a6b.local", port: 54321 }], "UDP host candidates only");
  const code = packSig(g);
  assert.ok(code.length <= 150, `code is ${code.length} characters`);
  // the whole link fits the QR encoder (213 characters)
  assert.ok(("https://app.getfloorcall.com/#/link/" + code).length <= 213);
  const back = unpackSig(code)!;
  assert.equal(back.s, 0xdeadbeef); assert.equal(back.ufrag, "Kq3f"); assert.equal(back.pwd, "x9Lm2Qp8Rt5Vw1Yz7Bc4Df6G");
  assert.deepEqual([...back.fp], [...g.fp]); assert.deepEqual(back.cands, g.cands);
});

test("plain local addresses are kept, private ones first, IPv6 dropped", () => {
  const sdp = CHROME.replace(/a=candidate:3120813573[^\r]*/, "a=candidate:1 1 udp 2122260223 fd00::1 5000 typ host\r\na=candidate:2 1 udp 2122194687 100.64.1.9 5001 typ host\r\na=candidate:3 1 UDP 2122129151 192.168.43.12 5002 typ host");
  const g = sigFromSdp(sdp, 7)!;
  assert.deepEqual(g.cands.map((c) => c.addr), ["192.168.43.12", "100.64.1.9"]);
  assert.deepEqual(unpackSig(packSig(g))!.cands, g.cands.slice(0, 2));
});

test("the rebuilt SDP has everything a data channel needs", () => {
  const g = unpackSig(packSig(sigFromSdp(CHROME, 42)!))!;
  const sdp = sdpFromSig(g, "active");
  for (const line of ["m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "a=ice-ufrag:Kq3f", "a=setup:active", "a=sctp-port:5000",
    "a=fingerprint:sha-256 0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9:0A:1B:2C:3D:4E:5F:60:71:82:93:A4:B5:C6:D7:E8:F9",
    "a=candidate:1 1 udp 2122260223 0c5b4e2e-61d6-4a1b-a2b8-1c9d3e4f5a6b.local 54321 typ host generation 0"]) assert.ok(sdp.includes(line), line);
  assert.ok(sdp.endsWith("\r\n"));
});

test("a damaged or cut-off code is refused, not half-used", () => {
  const code = packSig(sigFromSdp(CHROME, 1)!);
  assert.equal(unpackSig(code.slice(0, 30)), null);
  assert.equal(unpackSig("not a code"), null);
  assert.equal(unpackSig(""), null);
  assert.equal(sigFromSdp("v=0\r\n", 1), null);
});
