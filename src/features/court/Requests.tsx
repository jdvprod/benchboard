/** What players and families asked the coaches for on FloorCall Live: fixed choices only (walk us through a play,
 * run it in practice, a drill for a skill). No free text and no replies, so it stays one way. Coaches clear them. */
import { useEffect, useState } from "react";
import { team, toast } from "../../data/store";
import { rpc } from "../../cloud/client";
import { go } from "../../app/router";
import { setUi } from "../../app/ui";
import { Card } from "../../ui/kit";
import { canShareBoards } from "./shareBoards";

export interface TeamRequest { kind: string; ref: string; n: number; names: string[]; at: string }

export function requestText(kind: string, ref: string) {
  if (kind === "walk") return `Walk us through “${ref}”`;
  if (kind === "rep") return `Run “${ref}” in practice`;
  if (kind === "drill") return `A drill for ${ref.toLowerCase()}`;
  if (kind === "board") return `Go over the ${ref.toLowerCase()} board`;
  if (kind === "form") return `Go over where we stand: ${ref}`;
  return ref;
}

let cache: { team: string; list: TeamRequest[] } | null = null;

export function PlayerRequests({ where }: { where: "home" | "court" }) {
  const t = team(), ok = !!t && canShareBoards(t);
  const [list, setList] = useState<TeamRequest[] | null>(cache && t && cache.team === t.id ? cache.list : null);
  useEffect(() => {
    if (!ok || !t) return;
    rpc("requests_for_team", { t: t.id }).then((d) => { const l = Array.isArray(d) ? d as TeamRequest[] : []; cache = { team: t.id, list: l }; setList(l); }).catch(() => setList((x) => x || []));
  }, [t?.id, ok]);
  if (!ok || !t || !list || !list.length) return null;
  const done = (r: TeamRequest) => {
    const next = list.filter((x) => x !== r); setList(next); cache = { team: t.id, list: next };
    rpc("request_done", { t: t.id, kind: r.kind, ref: r.ref }).catch((e) => { toast(e?.message || "Couldn't clear that. Check your connection."); setList(list); });
  };
  const open = (r: TeamRequest) => {
    if (r.kind === "drill") return go("practice");
    if (r.kind === "form") return go("formations");
    setUi({ courtTab: r.kind === "board" ? "boards" : "playbook" }); go("court");
  };
  return <Card title={`Asked for by your players${list.length > 1 ? ` (${list.length})` : ""}`} className={"req-card req-" + where}>
    <ul className="req-list">{list.map((r) => <li key={r.kind + "/" + r.ref}>
      <div className="req-what"><b>{requestText(r.kind, r.ref)}</b><span className="small muted">{r.n === 1 ? r.names[0] : `${r.names.slice(0, 2).join(", ")}${r.n > 2 ? ` and ${r.n - 2} more` : ""}`}</span></div>
      <span className="row" style={{ flexWrap: "nowrap", gap: 6 }}>
        <button className="btn sm" onClick={() => open(r)}>{r.kind === "drill" ? "Drills" : "Open"}</button>
        <button className="btn sm primary" onClick={() => done(r)} aria-label={`Done: ${requestText(r.kind, r.ref)}`}>Done</button>
      </span>
    </li>)}</ul>
    <p className="keys" style={{ marginTop: 8 }}>Players and families can only pick from a few set requests on FloorCall Live, and they can't message you here. Done clears it for everyone who asked.</p>
  </Card>;
}
