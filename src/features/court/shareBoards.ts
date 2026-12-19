/** Sharing drawing boards and formations with the team on FloorCall Live (signed-in players and families, read only).
 * One payload per team: the boards the coach marked shared, and the formations if the coach shared them. */
import { boardOf, player, team, toast } from "../../data/store";
import { Board, Stroke, Team } from "../../data/model";
import { cloudAvailable, currentUser, rpc } from "../../cloud/client";
import { isLinked, roleOn } from "../../cloud/sync";
import { rotateLineup } from "../../sports/volleyball/engine";
import { defaultFormations, Formations } from "../../sports/volleyball/formations";
import { liberoFor } from "../lineup/LineupPage";

export const BOARD_NAMES: Board["name"][] = ["def", "hit", "serve"];
/** one token per court position (P1–P6) in a rotation, as players see it: jersey number and position, no names */
export interface FormTok { k: string; num: string; pos: string; lib?: boolean }
export interface SharedBoards { boards?: Partial<Record<Board["name"], Stroke[]>>; form?: Formations & { toks: FormTok[][] } }

export const canShareBoards = (t: Team | null | undefined = team()) => {
  if (!t) return false; const role = roleOn(t.id);
  return cloudAvailable() && !!currentUser() && isLinked(t.id) && (role === "owner" || role === "coach");
};

/** who stands where in each rotation, from the starting lineup (libero swapped in), as numbers and positions */
export function formTokens(t: Team): FormTok[][] | null {
  const L = t.defLineup; if (!L || L.lu.length !== 6) return null;
  return [1, 2, 3, 4, 5, 6].map((r) => {
    const lu = rotateLineup(L.lu, r - 1), li = liberoFor(lu, L.lib, L.libSrv);
    return lu.map((id, i) => { const lib = li === i, p = player(lib ? L.lib : id); return { k: String(i + 1), num: p?.num || "", pos: lib ? "L" : p?.pos || "", ...(lib ? { lib: true } : {}) }; });
  });
}

export function sharedPayload(t: Team): SharedBoards {
  const out: SharedBoards = {}, sh = t.settings.sharedBoards || [];
  const boards: SharedBoards["boards"] = {};
  for (const n of BOARD_NAMES) if (sh.includes(n)) boards[n] = boardOf(n, t.id).strokes.map((s) => ({ tool: s.tool, color: s.color, pts: s.pts.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2)] as [number, number]) }));
  if (Object.keys(boards).length) out.boards = boards;
  const toks = t.settings.shareForm ? formTokens(t) : null;
  if (toks) { const F = t.formations || defaultFormations(); out.form = { receive: F.receive, serve: F.serve, base: F.base, toks }; }
  return out;
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** publishes what's shared now (a short wait so a drawing session sends once); quiet unless it fails */
export function publishBoards(now = false) {
  const t = team(); if (!t || !canShareBoards(t)) return;
  const go = () => { timer = null; const cur = team(); if (!cur || cur.id !== t.id) return; rpc("boards_publish", { t: t.id, d: sharedPayload(cur) }).catch((e) => toast(e?.message || "Couldn't update what the team sees. Check your connection.")); };
  if (timer) clearTimeout(timer);
  if (now) go(); else timer = setTimeout(go, 1500);
}
