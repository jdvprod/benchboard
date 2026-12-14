// Supabase Edge Function: match notifications for families who follow a team on FloorCall Live.
// Deploy: Dashboard → Edge Functions → Deploy a new function → Via Editor, name it "notify", paste this file.
//         (or: supabase functions deploy notify)
// Secrets (Edge Functions → Secrets): VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY (make them in the app: Settings → Setup check →
//         Make notification keys), and VAPID_SUBJECT (mailto: your contact email).
// Supabase provides SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.
//
// Actions (POST JSON):
//   { action: "key" }                                     → { key } public key for subscribing (anyone)
//   { action: "subscribe", code, sub, starts, finals, sets?, player? } → follow a team by its FloorCall Live team code (signed-in accounts);
//                                                          sets: the score after every set, one lock-screen notification that updates
//                                                          with a player id, finals start with that player's line
//   { action: "unsubscribe", endpoint }                   → stop (anyone with the subscription)
//   { action: "send", team_id, match_id, kind, title, body, base, lines?, set? } → a coach of that team announces a start, a set (with its number) or a final,
//     or (kind "post", match_id = the announcement's id) a team announcement to every follower
//                                                          (lines: { playerId: "Maya C.: 14 kills, 8 digs" } for followed players)
//     or (kind "duty", match_id = the work game plus a crew stamp, lines: { playerId: "Maya: line judge, 11:00 AM, Court 4" }) work assignments, each family only its own
//     or (kind "note", match_id = the note's id) a coach's note or evaluation: only to the accounts it's for (the players'
//     linked accounts, or the whole team), and only a heads-up: the note itself stays behind sign-in
import webpush from "npm:web-push@3.6.7";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type", "access-control-allow-methods": "POST, OPTIONS" };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });
const URL_ = Deno.env.get("SUPABASE_URL")!, SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const svc = { apikey: SERVICE, authorization: "Bearer " + SERVICE, "content-type": "application/json" };
const rest = (path: string, init: RequestInit = {}) => fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: { ...svc, ...(init.headers || {}) } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  let b: any; try { b = await req.json(); } catch { return json(400, { error: "Bad request." }); }
  if (!pub || !priv) return json(503, { error: "Notifications aren't set up on the server yet." });
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:notifications@example.com", pub, priv);

  if (b.action === "key" || b.ping) return json(200, { key: pub, v: 46 }); // v: which version of this file is deployed (46: set scores, note heads-ups)

  if (b.action === "subscribe") {
    const code = String(b.code || "").toUpperCase().trim(), sub = b.sub || {};
    if (!/^[A-Z0-9]{4,12}$/.test(code) || !/^https:\/\//.test(sub.endpoint || "") || !sub.keys?.p256dh || !sub.keys?.auth) return json(400, { error: "That subscription isn't valid." });
    // following a team needs a free FloorCall account: the subscription is kept with it
    const who = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON, authorization: req.headers.get("authorization") || "" } }).then((r) => r.ok ? r.json() : null).catch(() => null);
    if (!who?.id) return json(401, { error: "Sign in to turn on notifications." });
    const share = await rest(`season_shares?select=team_id&code=eq.${code}&limit=1`).then((r) => r.json()).catch(() => []);
    if (!share?.[0]) return json(404, { error: "That team page isn't shared anymore." });
    const row = { endpoint: sub.endpoint, team_id: share[0].team_id, p256dh: sub.keys.p256dh, auth: sub.keys.auth, starts: b.starts !== false, finals: b.finals !== false, sets: b.sets === true, player: /^[\w-]{1,40}$/.test(String(b.player || "")) ? String(b.player) : null, user_id: who.id };
    const r = await rest("push_subs?on_conflict=endpoint", { method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) });
    return r.ok ? json(200, { ok: true }) : json(500, { error: "Couldn't save the subscription." });
  }

  if (b.action === "unsubscribe") {
    if (!b.endpoint) return json(400, { error: "Missing subscription." });
    await rest(`push_subs?endpoint=eq.${encodeURIComponent(b.endpoint)}`, { method: "DELETE" });
    return json(200, { ok: true });
  }

  if (b.action === "send") {
    // only a coach or owner of the team can announce its matches: ask the database as the caller
    const auth = req.headers.get("authorization") || "";
    const team = String(b.team_id || ""), match = String(b.match_id || ""), kind = b.kind === "final" ? "final" : b.kind === "start" ? "start" : b.kind === "post" ? "post" : b.kind === "set" ? "set" : b.kind === "note" ? "note" : b.kind === "duty" ? "duty" : "";
    const setN = Number.isInteger(b.set) && b.set > 0 && b.set < 10 ? b.set : 0;
    if (!team || !match || !kind || (kind === "set" && !setN)) return json(400, { error: "Missing match details." });
    const can = await fetch(`${URL_}/rest/v1/rpc/can_edit`, { method: "POST", headers: { apikey: ANON, authorization: auth, "content-type": "application/json" }, body: JSON.stringify({ t: team }) }).then((r) => r.ok ? r.json() : false).catch(() => false);
    if (can !== true) return json(403, { error: "Only the team's coaches can send notifications." });
    // once per match and kind, however many coaches' devices ask
    const first = await rest("push_sent", { method: "POST", headers: { prefer: "return=minimal" }, body: JSON.stringify({ match_id: kind === "set" ? match + ":s" + setN : match, kind, team_id: team }) });
    if (!first.ok) return json(200, { sent: 0, duplicate: true });
    const code = (await rest(`season_shares?select=code&team_id=eq.${encodeURIComponent(team)}&order=created_at.desc&limit=1`).then((r) => r.json()).catch(() => []))?.[0]?.code;
    const base = /^https?:\/\//.test(b.base || "") ? String(b.base) : "";
    const url = kind === "note" ? (base ? `${base}#/notes` : "/") : code && base ? (kind === "post" ? `${base}#/t/${code}/news` : `${base}#/t/${code}/m/${match}`) : base || "/";
    let subs: any[];
    const lines: Record<string, string> = b.lines && typeof b.lines === "object" ? b.lines : {};
    const list = (xs: string[]) => "(" + xs.map((x) => '"' + String(x).replace(/["\\]/g, "") + '"').join(",") + ")";
    if (kind === "duty") {
      // work-duty assignments: each family gets only its own player's job (by the player they follow, or their linked account)
      const pids = Object.keys(lines).filter((k) => /^[\w-]{1,60}$/.test(k) && typeof lines[k] === "string").slice(0, 30);
      const T = encodeURIComponent(team), L = encodeURIComponent(list(pids));
      const followers: any[] = pids.length ? await rest(`push_subs?select=endpoint,p256dh,auth,player,user_id&team_id=eq.${T}&player=in.${L}`).then((r) => r.json()).catch(() => []) : [];
      const links: any[] = pids.length ? await rest(`member_players?select=user_id,player_id&team_id=eq.${T}&player_id=in.${L}`).then((r) => r.json()).catch(() => []) : [];
      const uids = [...new Set((Array.isArray(links) ? links : []).map((x) => x.user_id).filter(Boolean))];
      const linked: any[] = uids.length ? await rest(`push_subs?select=endpoint,p256dh,auth,player,user_id&team_id=eq.${T}&user_id=in.${encodeURIComponent(list(uids))}`).then((r) => r.json()).catch(() => []) : [];
      const by = new Map<string, any>();
      const add = (sub: any, pid: string) => { const x = by.get(sub.endpoint) || { ...sub, pids: new Set<string>() }; x.pids.add(pid); by.set(sub.endpoint, x); };
      for (const f of Array.isArray(followers) ? followers : []) add(f, f.player);
      for (const sub of Array.isArray(linked) ? linked : []) for (const l of links) if (l.user_id === sub.user_id && pids.includes(l.player_id)) add(sub, l.player_id);
      subs = [...by.values()];
    } else if (kind === "note") {
      // who the note is for, from the database (not from the request)
      const n = (await rest(`team_notes?select=audience,players&id=eq.${encodeURIComponent(match)}&team_id=eq.${encodeURIComponent(team)}`).then((r) => r.json()).catch(() => []))?.[0];
      if (!n) return json(404, { error: "That note is gone." });
      const who: any[] = n.audience === "players"
        ? (n.players?.length ? await rest(`member_players?select=user_id&team_id=eq.${encodeURIComponent(team)}&player_id=in.${encodeURIComponent(list(n.players))}`).then((r) => r.json()).catch(() => []) : [])
        : await rest(`members?select=user_id&team_id=eq.${encodeURIComponent(team)}&status=eq.active`).then((r) => r.json()).catch(() => []);
      const ids = [...new Set((Array.isArray(who) ? who : []).map((x) => x.user_id).filter(Boolean))];
      subs = ids.length ? await rest(`push_subs?select=endpoint,p256dh,auth,player&team_id=eq.${encodeURIComponent(team)}&user_id=in.${encodeURIComponent(list(ids))}`).then((r) => r.json()).catch(() => []) : [];
    } else subs = await rest(`push_subs?select=endpoint,p256dh,auth,player&team_id=eq.${encodeURIComponent(team)}${kind === "post" ? "" : `&${kind === "start" ? "starts" : kind === "set" ? "sets" : "finals"}=is.true`}`).then((r) => r.json()).catch(() => []);
    const payload = (s: any) => {
      if (kind === "duty") return JSON.stringify({ title: String(b.title || "").slice(0, 120), body: [...s.pids].map((p: string) => String(lines[p]).slice(0, 120)).join("\n").slice(0, 240), url: code && base ? `${base}#/t/${code}` : base || "/", tag: match + ":duty" });
      const mine = s.player && typeof lines[s.player] === "string" ? String(lines[s.player]).slice(0, 80) : ""; return JSON.stringify({ title: String(b.title || "").slice(0, 120), body: ((mine ? mine + " · " : "") + String(b.body || "")).slice(0, 240), url, tag: kind === "post" ? match + ":post" : kind === "note" ? match + ":note" : match + ":live", quiet: kind === "set" }); }; // start, sets and final replace one another on the lock screen
    let sent = 0;
    await Promise.all(subs.map(async (s) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload(s), { TTL: kind === "start" || kind === "set" ? 3600 : 86400 }); sent++; }
      catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) await rest(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: "DELETE" }); }
    }));
    return json(200, { sent });
  }
  return json(400, { error: "Unknown action." });
});
