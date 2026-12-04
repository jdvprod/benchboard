/** Bluetooth motion sensors for the jump counter, through Web Bluetooth (Chrome on Android, Mac, Windows and
 * Chromebooks; on iPhone, a Web Bluetooth browser such as Bluefy). Two kinds that hand over raw acceleration:
 *
 *  - Polar H10 chest strap and Polar Verity Sense armband: Polar publishes its measurement protocol (PMD), and both
 *    stream 3-axis acceleration in milli-g. The parser here handles the plain and the delta-compressed frames.
 *  - Puck.js (Espruino), a $40 programmable button with an accelerometer: on connect we send it a few lines of
 *    JavaScript that stream readings back over its serial-over-Bluetooth link.
 *
 * Most fitness bands (Fitbit, Mi Band, Whoop) don't let other apps read their raw motion, so they can't time a jump.
 * Every reading becomes (time in seconds, size of the acceleration in m/s²) for the same JumpCounter the phone uses. */
import { G } from "./jumpSensor";

export const PMD_SERVICE = "fb005c80-02e7-f387-1cad-8acd2d8df0c8";
const PMD_CONTROL = "fb005c81-02e7-f387-1cad-8acd2d8df0c8", PMD_DATA = "fb005c82-02e7-f387-1cad-8acd2d8df0c8";
export const UART_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const UART_TX = "6e400002-b5a3-f393-e0a9-e50e24dcca9e", UART_RX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

export interface SensorLink { name: string; stop: () => void }
export type Feed = (t: number, a: number) => void;

/** Reads an unsigned or signed little-endian integer of `bits` bits starting at bit `pos` of a byte array. */
function bitsAt(b: Uint8Array, pos: number, bits: number, signed: boolean): number {
  let v = 0;
  for (let i = 0; i < bits; i++) { const p = pos + i; if (b[p >> 3] & (1 << (p & 7))) v |= 2 ** i; }
  if (signed && bits > 0 && v >= 2 ** (bits - 1)) v -= 2 ** bits;
  return v;
}

/** Decodes one Polar PMD accelerometer frame into samples [x, y, z] in milli-g.
 * Frame: [0] measurement type (2 = acc), [1..8] timestamp (ns), [9] frame type, then data. Frame types 0, 1, 2 are
 * plain 8, 16 and 24-bit samples; with the high bit set (0x80) it's delta-compressed: a reference sample, then blocks
 * of [bits per delta, sample count, packed deltas], each sample the previous one plus its delta. */
export function parsePmdAcc(buf: Uint8Array, resolution = 16): { ts: bigint; samples: [number, number, number][] } | null {
  if (buf.length < 10 || buf[0] !== 0x02) return null;
  let ts = 0n; for (let i = 8; i >= 1; i--) ts = (ts << 8n) | BigInt(buf[i]);
  const ft = buf[9], out: [number, number, number][] = [];
  if (ft & 0x80) {
    const rb = Math.ceil(resolution / 8); let o = 10;
    if (buf.length < o + 3 * rb) return { ts, samples: out };
    const read = (k: number) => bitsAt(buf, (o + k * rb) * 8, resolution, true);
    let prev: [number, number, number] = [read(0), read(1), read(2)]; out.push(prev); o += 3 * rb;
    while (o + 2 <= buf.length) {
      const bits = buf[o], count = buf[o + 1]; o += 2;
      const bytes = Math.ceil((bits * 3 * count) / 8); if (o + bytes > buf.length || bits === 0) break;
      const blk = buf.subarray(o, o + bytes); let p = 0;
      for (let s = 0; s < count; s++) { const d: [number, number, number] = [0, 0, 0]; for (let c = 0; c < 3; c++) { d[c] = bitsAt(blk, p, bits, true); p += bits; } prev = [prev[0] + d[0], prev[1] + d[1], prev[2] + d[2]]; out.push(prev); }
      o += bytes;
    }
  } else {
    const size = ft === 0 ? 1 : ft === 1 ? 2 : ft === 2 ? 3 : 0; if (!size) return { ts, samples: out };
    for (let o = 10; o + 3 * size <= buf.length; o += 3 * size) out.push([0, 1, 2].map((c) => bitsAt(buf, (o + c * size) * 8, size * 8, true)) as [number, number, number]);
  }
  return { ts, samples: out };
}

/** Picks the stream settings from the sensor's answer to "what can you do": the fastest rate up to 200 Hz, the
 * widest range (landings hit hard), 16-bit. Answer: [0xF0, 0x01, type, status, more, then (setting, count, values…)]. */
export function pmdStart(settings: Uint8Array | null): { cmd: Uint8Array; rate: number } {
  const pick: Record<number, number[]> = {};
  if (settings && settings.length > 5 && settings[0] === 0xf0 && settings[3] === 0) {
    let o = 5; while (o + 2 <= settings.length) { const ty = settings[o], n = settings[o + 1]; o += 2; const v: number[] = []; for (let i = 0; i < n && o + 2 <= settings.length; i++, o += 2) v.push(settings[o] | (settings[o + 1] << 8)); pick[ty] = v; }
  }
  const rates = (pick[0] || [200, 100, 50, 25]).filter((r) => r <= 200), rate = rates.length ? Math.max(...rates) : 52;
  const res = pick[1]?.includes(16) ? 16 : pick[1]?.[0] ?? 16, range = pick[2]?.length ? Math.max(...pick[2]) : 8;
  const le = (v: number) => [v & 0xff, (v >> 8) & 0xff];
  return { rate, cmd: new Uint8Array([0x02, 0x02, 0x00, 0x01, ...le(rate), 0x01, 0x01, ...le(res), 0x02, 0x01, ...le(range)]) };
}

async function bt(): Promise<any> {
  const b = (navigator as any).bluetooth;
  if (!b) throw new Error("This browser can't use Bluetooth sensors. Use Chrome on Android, a Mac, Windows or a Chromebook; on iPhone, the Bluefy browser.");
  return b;
}

/** Polar H10 or Verity Sense: stream the accelerometer and feed every sample to the counter. */
export async function connectPolar(feed: Feed, onDrop?: () => void): Promise<SensorLink> {
  const dev = await (await bt()).requestDevice({ filters: [{ namePrefix: "Polar" }], optionalServices: [PMD_SERVICE] });
  dev.addEventListener("gattserverdisconnected", () => onDrop?.());
  const gatt = await dev.gatt.connect(), svc = await gatt.getPrimaryService(PMD_SERVICE);
  const ctl = await svc.getCharacteristic(PMD_CONTROL), data = await svc.getCharacteristic(PMD_DATA);
  let answer: Uint8Array | null = null, waiting: ((b: Uint8Array) => void) | null = null;
  await ctl.startNotifications(); ctl.addEventListener("characteristicvaluechanged", (e: any) => { const b = new Uint8Array(e.target.value.buffer); if (b[1] === 0x01) answer = b; waiting?.(b); });
  const ask = (cmd: number[] | Uint8Array) => new Promise<Uint8Array>((ok) => { waiting = ok; ctl.writeValue(new Uint8Array(cmd)).catch(() => ok(new Uint8Array())); setTimeout(() => ok(new Uint8Array()), 1500); });
  await ask([0x01, 0x02]); // what accelerometer settings do you support?
  const { cmd, rate } = pmdStart(answer);
  // timestamps: each frame is stamped with its last sample; spread the samples back from it at the stream's rate
  let t0: bigint | null = null;
  await data.startNotifications();
  data.addEventListener("characteristicvaluechanged", (e: any) => {
    const f = parsePmdAcc(new Uint8Array(e.target.value.buffer)); if (!f || !f.samples.length) return;
    if (t0 == null) t0 = f.ts;
    const tLast = Number(f.ts - t0) / 1e9, n = f.samples.length;
    f.samples.forEach((s, i) => feed(tLast - (n - 1 - i) / rate, (Math.hypot(s[0], s[1], s[2]) / 1000) * G));
  });
  await ask(cmd);
  return { name: dev.name || "Polar sensor", stop: () => { try { ctl.writeValue(new Uint8Array([0x03, 0x02])); } catch { /* already gone */ } try { gatt.disconnect(); } catch { /* fine */ } } };
}

/** The program sent to a Puck.js: accelerometer on at 104 Hz and set to ±8 g (register 0x10 of its LSM6DS3: 104 Hz,
 * 8 g), readings as the raw size of the acceleration, sent ten at a time with the device clock so the radio isn't
 * flooded. The app works out the scale from the first second at rest, so it doesn't depend on the range. */
export const PUCK_CODE = "\x03\x10echo(0);Puck.accelOn(104);try{Puck.accelWr(0x10,0x4C);}catch(e){}var B=[],T0=0;Puck.on('accel',function(d){var a=d.acc;if(!B.length)T0=getTime();B.push(Math.round(Math.sqrt(a.x*a.x+a.y*a.y+a.z*a.z)));if(B.length>=10){Bluetooth.println('A'+Math.round(T0*1000)+','+B.join(','));B=[];}});\n";

/** Turns the Puck's lines ("A<ms>,v,v,…") into raw samples; returns what's left of a partial line. */
export function parsePuck(text: string, feed: Feed, hz = 104): string {
  const lines = text.split("\n"), rest = lines.pop() || "";
  for (const raw of lines) {
    const l = raw.trim(); if (!l.startsWith("A")) continue;
    const parts = l.slice(1).split(",").map(Number); if (parts.length < 2 || parts.some((x) => !Number.isFinite(x))) continue;
    const t0 = parts[0] / 1000; parts.slice(1).forEach((v, i) => feed(t0 + i / hz, v));
  }
  return rest;
}

/** Scales raw readings to m/s² from the first `n` readings, taken at rest (standing still reads 1 g). */
export function calibrated(feed: Feed, n = 60): Feed {
  const first: [number, number][] = []; let k = 0;
  return (t, raw) => {
    if (!k) { first.push([t, raw]); if (first.length < n) return; const s = first.map((x) => x[1]).sort((a, b) => a - b); k = s[Math.floor(s.length / 2)] || 1; for (const [tt, v] of first) feed(tt, (v / k) * G); return; }
    feed(t, (raw / k) * G);
  };
}

/** Puck.js: send the program, then listen. */
export async function connectPuck(feed: Feed, onDrop?: () => void): Promise<SensorLink> {
  const dev = await (await bt()).requestDevice({ filters: [{ namePrefix: "Puck.js" }], optionalServices: [UART_SERVICE] });
  dev.addEventListener("gattserverdisconnected", () => onDrop?.());
  const gatt = await dev.gatt.connect(), svc = await gatt.getPrimaryService(UART_SERVICE);
  const tx = await svc.getCharacteristic(UART_TX), rx = await svc.getCharacteristic(UART_RX);
  let buf = ""; const dec = new TextDecoder();
  const scaled = calibrated(feed);
  await rx.startNotifications(); rx.addEventListener("characteristicvaluechanged", (e: any) => { buf = parsePuck(buf + dec.decode(e.target.value), scaled); });
  const send = async (s: string) => { const b = new TextEncoder().encode(s); for (let i = 0; i < b.length; i += 20) await tx.writeValue(b.slice(i, i + 20)); };
  await send(PUCK_CODE);
  return { name: dev.name || "Puck.js", stop: () => { send("\x03\x10Puck.accelOff();\n").catch(() => {}).finally(() => { try { gatt.disconnect(); } catch { /* fine */ } }); } };
}

/* ---------- WitMotion WT901BLECL (and its Bluetooth 5.0 siblings) ----------
 * Notifications on 0xFFE4 carry 20-byte packets: 0x55 0x61, then acceleration, angular velocity and angle, three
 * signed 16-bit little-endian values each; acceleration = value / 32768 × 16 g. Commands go to 0xFFE9 as FF AA reg
 * lo hi: unlock (FF AA 69 88 B5), return rate (register 03, 0x09 = 100 Hz). The packets carry no clock, so samples are
 * spaced at the set rate and re-anchored to the arrival time if they drift. */
export const WIT_SERVICE = "0000ffe5-0000-1000-8000-00805f9a34fb";
const WIT_NOTIFY = "0000ffe4-0000-1000-8000-00805f9a34fb", WIT_WRITE = "0000ffe9-0000-1000-8000-00805f9a34fb";
export const WIT_UNLOCK = [0xff, 0xaa, 0x69, 0x88, 0xb5], WIT_RATE_100 = [0xff, 0xaa, 0x03, 0x09, 0x00], WIT_SAVE = [0xff, 0xaa, 0x00, 0x00, 0x00];

/** Pulls acceleration samples (in g) out of a byte stream; returns the unread tail (a packet split across messages). */
export function parseWit(bytes: Uint8Array, out: [number, number, number][]): Uint8Array {
  let i = 0;
  while (i + 20 <= bytes.length) {
    if (bytes[i] !== 0x55 || bytes[i + 1] !== 0x61) { i++; continue; }
    const v = (k: number) => { const u = bytes[i + 2 + 2 * k] | (bytes[i + 3 + 2 * k] << 8); return ((u >= 0x8000 ? u - 0x10000 : u) / 32768) * 16; };
    out.push([v(0), v(1), v(2)]); i += 20;
  }
  // keep a possible partial packet (from its header on)
  let k = i; while (k < bytes.length && !(bytes[k] === 0x55 && (k + 1 >= bytes.length || bytes[k + 1] === 0x61))) k++;
  return bytes.slice(k);
}

/** Times samples that come without a clock. The sensor's own rate isn't what arrives: Bluetooth (an iPhone above all)
 * delivers in bursts, sometimes slower than the sensor sends, and the speed-up command may not take. So the rate is
 * measured from what actually arrives over the last few seconds, samples are spaced evenly at that rate, and the clock
 * only ever moves forward: it catches up when it falls behind real time and slows when it runs ahead, never jumping
 * back (a backward jump made the counter throw readings away, right in the middle of a jump). */
export function sampleClock(hz: number) {
  let t: number | null = null, rate = hz, count = 0; const seen: [number, number][] = [];
  const clock = (arrival: number, n: number): number[] => {
    seen.push([arrival, count]); count += n;
    while (seen.length > 2 && arrival - seen[0][0] > 4) seen.shift();
    const span = arrival - seen[0][0]; if (span > 1) rate = Math.max(5, Math.min(400, (count - n - seen[0][1]) / span || rate));
    let step = 1 / rate;
    if (t == null || arrival - (t + n * step) > 0.3) t = arrival - n * step; // behind real time: catch up
    else if (t + n * step - arrival > 0.15) step *= 0.5; // ahead: tighten the spacing until real time catches up
    const out: number[] = []; for (let i = 0; i < n; i++) { t += step; out.push(t); }
    return out;
  };
  clock.rate = () => rate;
  return clock;
}

export async function connectWit(feed: Feed, onDrop?: () => void): Promise<SensorLink> {
  const dev = await (await bt()).requestDevice({ filters: [{ namePrefix: "WT" }, { services: [WIT_SERVICE] }], optionalServices: [WIT_SERVICE] });
  dev.addEventListener("gattserverdisconnected", () => onDrop?.());
  const gatt = await dev.gatt.connect(), svc = await gatt.getPrimaryService(WIT_SERVICE);
  const rx = await svc.getCharacteristic(WIT_NOTIFY), tx = await svc.getCharacteristic(WIT_WRITE);
  const send = async (b: number[]) => { await tx.writeValue(new Uint8Array(b)); await new Promise((r) => setTimeout(r, 120)); };
  const HZ = 100, clock = sampleClock(HZ); let tail: Uint8Array = new Uint8Array();
  await rx.startNotifications();
  rx.addEventListener("characteristicvaluechanged", (e: any) => {
    const chunk = new Uint8Array(e.target.value.buffer), all = new Uint8Array(tail.length + chunk.length); all.set(tail); all.set(chunk, tail.length);
    const got: [number, number, number][] = []; tail = parseWit(all, got); if (!got.length) return;
    const ts = clock(performance.now() / 1000, got.length);
    got.forEach((s, i) => feed(ts[i], Math.hypot(s[0], s[1], s[2]) * G));
  });
  // speed it up from the default 10 readings a second to 100 (and keep that setting)
  await send(WIT_UNLOCK); await send(WIT_RATE_100); await send(WIT_SAVE);
  // if it's still slow a few seconds in, the command didn't take (it can be missed right after connecting): once more
  setTimeout(() => { if (clock.rate() < 50) void (async () => { try { await send(WIT_UNLOCK); await send(WIT_RATE_100); await send(WIT_SAVE); } catch { /* the readout says it's slow */ } })(); }, 3500);
  return { name: dev.name || "WitMotion sensor", stop: () => { try { gatt.disconnect(); } catch { /* fine */ } } };
}
