/** Film Room → AI film: how much court each named player covered on film, top speed, and where on our side the player
 * spent the rallies (heat map, with each zone's share of the time). From src/film/auto/moves.ts. */
import { useState } from "react";
import type { Match } from "../../data/model";
import { playerName } from "../../data/store";
import { CourtSvg } from "../../ui/court";
import { HEAT } from "../../film/auto/moves";

const metric = () => { try { return !/^en(-(US|GB|LR|MM))?$/i.test(navigator.language); } catch { return false; } };
const dist = (m: number) => (metric() ? `${Math.round(m)} m` : `${Math.round(m * 1.09361)} yd`);
const spd = (mps: number) => (metric() ? `${(mps * 3.6).toFixed(1)} km/h` : `${(mps * 2.23694).toFixed(1)} mph`);

/** Seconds in each of our six zones, from the 1 m heat grid (behind the end line counts as the back row). */
export function zoneTime(heat: number[]): Record<string, number> {
  const z: Record<string, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  heat.forEach((v, i) => {
    const x = i % HEAT.cols, y = Math.floor(i / HEAT.cols) + HEAT.y0, col = x < 3 ? 0 : x < 6 ? 1 : 2, front = y < 12;
    z[front ? ["4", "3", "2"][col] : ["5", "6", "1"][col]] += v;
  });
  return z;
}

export function Movement({ m }: { m: Match }) {
  const mv = m.moves || {}, ids = Object.keys(mv).sort((a, b) => mv[b].d - mv[a].d);
  const [who, setWho] = useState<string>("");
  if (!ids.length) return null;
  const p = who && mv[who] ? who : ids[0], x = mv[p];
  const zt = zoneTime(x.heat), total = Object.values(zt).reduce((a, b) => a + b, 0);
  const spots: [number, number][] = [];
  x.heat.forEach((v, i) => { const n = Math.min(40, Math.round(v * 4)); for (let k = 0; k < n; k++) spots.push([(i % HEAT.cols) + 0.5, Math.floor(i / HEAT.cols) + HEAT.y0 + 0.5]); });
  return <section className="card mv">
    <div className="row between"><h2>Court covered</h2>
      <select className="input" aria-label="Player" value={p} onChange={(e) => setWho(e.target.value)} style={{ width: "auto" }}>{ids.map((id) => <option key={id} value={id}>{playerName(id)}</option>)}</select></div>
    <div className="mv-grid">
      <CourtSvg half="us" label={`Where ${playerName(p)} spent the rallies`} className="courtsvg mv-court" counts={{ half: "us", byZone: Object.fromEntries(Object.entries(zt).map(([k, v]) => [k, Math.round(v)])), total: Math.round(total) || 1, heat: true, spots }} />
      <div className="mv-nums">
        <div><b>{dist(x.d)}</b><span>covered in {x.rallies} {x.rallies === 1 ? "rally" : "rallies"} on film</span></div>
        <div><b>{dist(x.rallies ? x.d / x.rallies : 0)}</b><span>a rally</span></div>
        <div><b>{spd(x.top)}</b><span>top speed (over half a second)</span></div>
      </div>
    </div>
    {ids.length > 1 && <div className="tbl"><table><thead><tr><th className="l">Player</th><th>Covered</th><th>A rally</th><th>Top speed</th></tr></thead>
      <tbody>{ids.map((id) => <tr key={id} className={id === p ? "pred-best" : undefined} onClick={() => setWho(id)} style={{ cursor: "pointer" }}><td className="l">{playerName(id)}</td><td>{dist(mv[id].d)}</td><td>{dist(mv[id].rallies ? mv[id].d / mv[id].rallies : 0)}</td><td>{spd(mv[id].top)}</td></tr>)}</tbody></table></div>}
    <p className="small muted" style={{ margin: 0 }}>Counted while the film reader followed the player and knew who it was (named by jersey number, by you, or from your tracked stats), so it's court covered on film, not every step of the match. The numbers in each zone are seconds there.</p>
  </section>;
}
