/** A whole team's jumps from one laptop or tablet: a Bluetooth sensor per player (WitMotion, Polar or Puck.js), all
 * connected at once, each counting into its own jump counter, side by side and live. Save it and every player's
 * session lands in her history and the Workload card, the same as a phone session. */
import { useEffect, useRef, useState } from "react";
import { activePlayers, patch, player, playerName, todayISO, uid } from "../../data/store";
import type { MotionRep } from "../../data/model";
import { connectPolar, connectPuck, connectWit, Feed, SensorLink } from "../../motion/ble";
import { G, JumpCounter, synthSensor } from "../../motion/jumpSensor";
import { inches } from "../../motion/mechanics";
import { Card } from "../../ui/kit";

type Kind = "wit" | "polar" | "puck";
interface Slot { key: string; who: string; kind: Kind; status: "idle" | "connecting" | "live" | "lost"; name: string; err: string; ctr: JumpCounter; link: SensorLink | null; saved: boolean }
const KINDS: [Kind, string][] = [["wit", "WitMotion"], ["polar", "Polar"], ["puck", "Puck.js"]];
const CONNECT: Record<Kind, (f: Feed, drop: () => void) => Promise<SensorLink>> = { wit: connectWit, polar: connectPolar, puck: connectPuck };

/** Tests: a fake sensor that plays a recorded practice back fast (set window.__FC_TEST_BT to a list of hang-time lists). */
function fakeConnect(n: number): (f: Feed) => Promise<SensorLink> {
  return async (feed) => {
    const flights = ((window as any).__FC_TEST_BT as number[][])[n % (window as any).__FC_TEST_BT.length], data = synthSensor(flights, 100, 3 + n); let i = 0;
    const id = setInterval(() => { for (let k = 0; k < 150 && i < data.length; k++, i++) feed(data[i].t, data[i].a); if (i >= data.length) { feed(data[data.length - 1].t + 1, G); clearInterval(id); } }, 16);
    return { name: `Test sensor ${n + 1}`, stop: () => clearInterval(id) };
  };
}

export function TeamSensors() {
  const ps = activePlayers();
  const [slots, setSlots] = useState<Slot[]>([]), [, tick] = useState(0), [ended, setEnded] = useState(false);
  const live = useRef<Slot[]>([]); live.current = slots;
  const bump = () => tick((x) => x + 1);
  useEffect(() => () => live.current.forEach((s) => s.link?.stop()), []);
  const add = () => { setEnded(false); setSlots((ss) => [...ss, { key: uid("sl"), who: ps.find((p) => !ss.some((s) => s.who === p.id))?.id || "", kind: ss[ss.length - 1]?.kind || "wit", status: "idle", name: "", err: "", ctr: new JumpCounter(), link: null, saved: false }]); };
  const edit = (key: string, ch: Partial<Slot>) => setSlots((ss) => ss.map((s) => (s.key === key ? { ...s, ...ch } : s)));
  const connect = async (s: Slot, n: number) => {
    edit(s.key, { status: "connecting", err: "" });
    try {
      const feed: Feed = (t, a) => { if (s.ctr.push(t, a)) bump(); };
      const drop = () => edit(s.key, { status: "lost", err: "Disconnected. Check its battery and range, then reconnect; the count so far is kept." });
      const link = await ((window as any).__FC_TEST_BT ? fakeConnect(n) : CONNECT[s.kind])(feed, drop);
      edit(s.key, { status: "live", name: link.name, link });
    } catch (e: any) { edit(s.key, { status: "idle", err: e?.name === "NotFoundError" ? "" : e?.message || "Couldn't connect." }); }
  };
  const end = () => { slots.forEach((s) => s.link?.stop()); setSlots((ss) => ss.map((s) => ({ ...s, link: null, status: s.status === "live" ? "idle" : s.status }))); setEnded(true); };
  const saveAll = () => {
    for (const s of slots) {
      const p = player(s.who); if (!p || s.saved || !s.ctr.jumps.length) continue;
      const c = s.ctr, rep: MotionRep = { id: uid("mo"), at: todayISO(), skill: "sensor", score: null, jump: c.best || null, m: { avg: c.avg || null, impact: c.hardest || null }, jumps: c.jumps.length };
      patch("players", p.id, { motion: [rep, ...(p.motion || [])].slice(0, 60) });
    }
    setSlots((ss) => ss.map((s) => ({ ...s, saved: s.saved || (!!player(s.who) && s.ctr.jumps.length > 0) })));
  };
  const anyLive = slots.some((s) => s.status === "live"), total = slots.reduce((n, s) => n + s.ctr.jumps.length, 0);
  return <>
    <p className="muted mo-lead">One laptop or tablet, a Bluetooth sensor on each player. Add a row per player, connect each sensor, and everyone's jumps count live, side by side. Chrome on a laptop or Android tablet handles several at once.</p>
    <Card title="Sensors">
      {!slots.length && <p className="muted">No sensors yet. Add one per player.</p>}
      <div className="tsn-rows">
        {slots.map((s, n) => <div key={s.key} className={"tsn-row tsn-" + s.status}>
          <select className="input" aria-label={`Player for sensor ${n + 1}`} value={s.who} onChange={(e) => edit(s.key, { who: e.target.value, saved: false })}>
            <option value="">Pick a player</option>{ps.map((x) => <option key={x.id} value={x.id} disabled={slots.some((o) => o !== s && o.who === x.id)}>{playerName(x.id)}</option>)}
          </select>
          <select className="input" aria-label={`Sensor type ${n + 1}`} value={s.kind} disabled={s.status === "live"} onChange={(e) => edit(s.key, { kind: e.target.value as Kind })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {s.status === "live" ? <span className="tsn-state">● {s.name}</span>
            : <button className="btn sm" disabled={s.status === "connecting"} onClick={() => connect(s, n)}>{s.status === "connecting" ? "Connecting…" : s.status === "lost" ? "Reconnect" : "Connect"}</button>}
          {s.status !== "live" && <button className="btn sm ghost" aria-label={`Remove sensor ${n + 1}`} onClick={() => { s.link?.stop(); setSlots((ss) => ss.filter((o) => o !== s)); }}>Remove</button>}
          {s.err && <p className="small tsn-err" role="alert">{s.err}</p>}
        </div>)}
      </div>
      <div className="row">
        <button className="btn" onClick={add}>Add a sensor</button>
        {anyLive && <button className="btn primary" onClick={end}>End the session</button>}
        {ended && total > 0 && <button className="btn primary" onClick={saveAll} disabled={slots.every((s) => s.saved || !player(s.who) || !s.ctr.jumps.length)}>{slots.some((s) => s.saved) && slots.every((s) => s.saved || !player(s.who) || !s.ctr.jumps.length) ? "Saved to every player's history" : "Save every player's session"}</button>}
      </div>
    </Card>
    {slots.length > 0 && <div className="tsn-board" aria-live="polite">
      {slots.map((s) => { const c = s.ctr, last = c.jumps[c.jumps.length - 1];
        return <div key={s.key} className={"tsn-card tsn-" + s.status}>
          <div className="tsn-hd"><b>{s.who ? playerName(s.who) : "No player"}</b><span className="small muted">{s.status === "live" ? "Counting" : s.status === "lost" ? "Disconnected" : ended ? "Done" : "Not connected"}</span></div>
          <div className="tsn-n"><b>{c.jumps.length}</b><span>jumps</span></div>
          <dl><div><dt>Last</dt><dd>{last ? `${inches(last.height)} in` : "—"}</dd></div><div><dt>Best</dt><dd>{c.best ? `${inches(c.best)} in` : "—"}</dd></div><div><dt>Avg</dt><dd>{c.avg ? `${inches(c.avg)} in` : "—"}</dd></div></dl>
        </div>; })}
    </div>}
  </>;
}
