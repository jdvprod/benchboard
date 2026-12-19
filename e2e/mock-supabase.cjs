// Used by the end-to-end tests. Minimal in-memory stand-in for the Supabase endpoints FloorCall uses, mirroring schema.sql rules.
const http = require("http");
const notes = [], noteLinks = [], aiGrants = new Map(), customDrills = [];
const users = new Map(); // email -> {id,email,pw}
const tokens = new Map(); // token -> userId
const helpers = new Map(), fees = new Map(), teams = new Map(), members = [], records = new Map(), invites = new Map(), shares = new Map(), seasonShares = new Map(), recruits = new Map(), boards = new Map();
const otps = new Map(); // email -> one-time sign-in code (new-device check)
const admins = new Set(), appErrors = [], staff = new Map();
const files = new Map(); // storage: "media/<team>/<file>" -> { type, data }
const tryoutsCloud = new Map(); // code -> {owner, data}
const tryoutRatings = new Map(); // code|user -> {code, user, name, ratings, at}
const signups = new Map(); // "team|item|job|user" -> {team_id, item, job, user, name, at}
const teamPlays = new Map(); // team_id -> plays the coaches shared
const teamBoards = new Map(); // team_id -> boards and formations the coaches shared
const teamRequests = []; // { team_id, user_id, name, kind, ref, at }
const beach = new Map(); // beach live shares: code -> {owner, data, updated}
const interest = []; // college staff -> a player's coaches {id, team_id, code, player, from, name, school, title, email, body, at, read}
const rsvps = new Map(); // availability: "team|item|user" -> {team_id, item, user, name, status, at}
const posts = []; // team announcements {id, team_id, body, by, pinned, at, reads:Set}
const films = new Map(), filmViews = new Map(); // film sessions by code; views by code:user
const L = { athletes: new Map(), access: [], sessions: new Map(), roster: new Map(), requests: [] }; // FloorCall Lessons (version 31)
const support = [], drillPicks = []; // drillPicks: version 33 // version 32: contact form messages
const pushSubs = new Map(), pushSent = new Set(), pushes = []; // notify function: subscriptions, sent (match:kind), and what went out
let clock = Date.now();
const now = () => new Date(++clock).toISOString();
const uid = () => "u" + Math.random().toString(36).slice(2, 10);
const BILL = { plans: new Map(), me: new Map(), subs: new Map(), customers: new Set(), last: null };
const isMember = (t, u) => members.some((m) => m.team_id === t && m.user_id === u && m.status !== "pending");
const canEdit = (t, u) => members.some((m) => m.team_id === t && m.user_id === u && m.role !== "viewer" && m.status !== "pending");
// verified coaches (version 30): accounts whose email has "unverified" in it start unverified; everyone else is verified
const coachVerify = new Map();
// parent livestreams (version 43)
const ST = { settings: new Map(), sessions: [], usage: new Map(), guardians: new Map() };
const stTeam = (c) => (shares.get(String(c || "").toUpperCase()) || seasonShares.get(String(c || "").toUpperCase()))?.team_id;
const stLive = (t, mid) => ST.sessions.find((x) => x.team_id === t && x.match_id === mid && !x.ended);
const stSet = (t) => ST.settings.get(t) || { enabled: true, cap: 3000 };
const stWho = (t, me) => { if (!me) return "sign-in"; const u = users.get(me); if (u?.band === "13-17") return "adult"; if (canEdit(t, me)) return "ok"; if (ST.guardians.get(t + "|" + me) === "approved") return "ok"; if (u?.meta?.kind === "parent" && u?.band !== "13-17") return "ok"; return "guardian"; };
const coachOk = (u) => admins.has(u) || (coachVerify.get(u)?.status || (/unverified/.test(users.get(u)?.email || "") ? "none" : "approved")) === "approved";
const COACH_STORES = ["opponents", "drills", "plans", "boards"];
function session(u) { const at = "at_" + uid(), rt = "rt_" + uid(); tokens.set(at, u.id); tokens.set(rt, u.id); return { access_token: at, refresh_token: rt, expires_in: 3600, user: { id: u.id, email: u.email, user_metadata: u.meta || {} } }; }
function send(res, code, body) { res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }); res.end(body === undefined ? "" : JSON.stringify(body)); }
function q(url) { const out = {}; for (const [k, v] of url.searchParams) out[k] = v; return out; }
const val = (s) => s.replace(/^(eq|gte|gt|in)\./, "");

// tournament schedules (version 46): the real "tourney" function's AES reader, run against a pretend AES event that starts today
const benchTotals = new Map();
const AESF = require("./fixtures/aes.cjs"), SWF = require("./fixtures/sw.cjs"), AESST = { court3: "Court 12", swCourt3: "AIM Sportsplex HQ Ct 5", watches: new Map() };
let TOURNEY = null;
function tourneyFn() {
  if (TOURNEY) return TOURNEY;
  let esb; try { esb = require("esbuild"); } catch { esb = require("/opt/npm-tools/node_modules/esbuild"); }
  const out = require("path").join(require("os").tmpdir(), "fc-tourney-fn.cjs");
  esb.buildSync({ entryPoints: [require("path").join(__dirname, "../supabase/functions/tourney/index.ts")], bundle: true, platform: "node", format: "cjs", outfile: out, logLevel: "error" });
  return (TOURNEY = require(out));
}
const localDay = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
async function tourneyMock(b, me, res) {
  if (!me) return send(res, 401, { error: "Sign in to read tournament schedules." });
  const T = tourneyFn(), day = { day1: localDay(0), day2: localDay(1) };
  const R = (src) => T.readers(src, src === "sw" ? SWF.fakeFetch(SWF.routes({ ...day, court3: AESST.swCourt3 })) : AESF.fakeFetch(AESF.routes({ court3: AESST.court3, ...day })), 0);
  try {
    if (b.action === "ping") return send(res, 200, { ok: true, table: true, alerts: true, checked: null });
    if (b.action === "event") { const src = T.sourceOf(String(b.link || "")); if (!src) return send(res, 400, { error: "That isn't an AES or SportWrench link." }); const l = src === "sw" ? T.parseSwLink(b.link) : T.parseAesLink(b.link), E = R(src); return send(res, 200, { ...l, src, ...(await E.event(E.get, l.key)) }); }
    if (b.action === "find") return send(res, 200, { teams: await T.findTeams(R(b.src), String(b.key), String(b.q || "")) });
    if (b.action === "teams") { const E = R(b.src); return send(res, 200, { teams: await E.teams(E.get, String(b.key), String(b.division)) }); }
    if (b.action === "schedule") { const E = R(b.src); return send(res, 200, await E.schedule(E.get, String(b.key), String(b.division), String(b.team))); }
    if (b.action === "watch" || b.action === "unwatch") {
      if (!canEdit(b.team_id, me)) return send(res, 403, { error: "Only the team's coaches can turn on schedule alerts." });
      if (b.action === "unwatch") AESST.watches.delete(b.team_id + "|" + b.tournament_id); else AESST.watches.set(b.team_id + "|" + b.tournament_id, { ...b });
      return send(res, 200, { ok: true });
    }
  } catch (e) { return send(res, 502, { error: "AES didn't answer. Try again in a minute, or paste the schedule instead." }); }
  return send(res, 400, { error: "Unknown action." });
}
module.exports = (port) => new Promise((ok) => { const srv = http.createServer((req, res) => {
  if (req.method === "OPTIONS") return send(res, 204);
  const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => {
    const raw = Buffer.concat(chunks), isJson = !/^(image|video)\//.test(req.headers["content-type"] || ""), body = isJson ? raw.toString() : "";
    const url = new URL(req.url, "http://x"), p = url.pathname, b = body ? JSON.parse(body) : null;
    // Storage: public pictures (no key needed, like Supabase's public buckets)
    if (p.startsWith("/storage/v1/object/public/")) { const f = files.get(p.slice("/storage/v1/object/public/".length)); if (!f) return send(res, 404, { message: "not found" }); res.writeHead(200, { "content-type": f.type, "access-control-allow-origin": "*" }); return res.end(f.data); }
    const tok = (req.headers.authorization || "").replace("Bearer ", ""), me = tokens.get(tok) || null;
    if (p === "/__mock/strip-terms") { for (const u of users.values()) if (u.meta) delete u.meta.terms_version; return send(res, 204); } // simulate accounts made before the terms existed
    if (p === "/__mock/pushes") return send(res, 200, { subs: [...pushSubs.values()], pushes }); // test inspection only
    if (p === "/__mock/pushsub") { const tm = [...teams.values()].find((x) => x.name === b.team_name), u = [...users.values()].find((x) => x.email === b.email); if (!tm || !u) return send(res, 404, { message: "no" }); pushSubs.set(b.endpoint, { endpoint: b.endpoint, team_id: tm.id, starts: true, finals: true, sets: false, player: null, user_id: u.id }); return send(res, 204); } // test only: a family's phone follows the team
    if (p === "/__mock/make-admin") { const u = [...users.values()].find((x) => x.email === url.searchParams.get("email")); if (u) admins.add(u.id); return send(res, u ? 204 : 404); }
    if (p === "/__mock/otp") return send(res, 200, { code: otps.get(url.searchParams.get("email")) || null }); // test inspection only: "read the email"
    if (p === "/__mock/records") return send(res, 200, [...records.values()]); // test inspection only
    if (p === "/__mock/users") return send(res, 200, [...users.values()].map((u) => ({ email: u.email, meta: u.meta }))); // test inspection only
    if (!req.headers.apikey && p !== "/__mock/stripe-checkout") return send(res, 401, { message: "no apikey" });
    // auth
    if (p === "/auth/v1/signup") { if ([...users.values()].some((u) => u.email === b.email)) return send(res, 400, { msg: "User already registered" }); const u = { id: uid(), email: b.email, pw: b.password, meta: b.data || {}, band: (b.data || {}).age || null }; users.set(u.id, u); return send(res, 200, session(u)); }
    if (p === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") { const u = [...users.values()].find((x) => x.email === b.email && x.pw === b.password); return u ? send(res, 200, session(u)) : send(res, 400, { error_description: "Invalid login credentials" }); }
    if (p === "/auth/v1/token") { const id = tokens.get(b.refresh_token); return id ? send(res, 200, session(users.get(id))) : send(res, 400, { error: "invalid" }); }
    if (p === "/auth/v1/otp") { const u = [...users.values()].find((x) => x.email === b.email); if (!u && b.create_user === false) return send(res, 422, { msg: "Signups not allowed for otp" }); otps.set(b.email, String(100000 + Math.floor(Math.random() * 900000))); return send(res, 200, {}); }
    if (p === "/auth/v1/verify") { const u = [...users.values()].find((x) => x.email === b.email); if (!u || b.type !== "email" || !otps.has(b.email) || otps.get(b.email) !== b.token) return send(res, 403, { code: "otp_expired", msg: "Token has expired or is invalid" }); otps.delete(b.email); return send(res, 200, session(u)); }
    if (p === "/auth/v1/logout" || p === "/auth/v1/recover") return send(res, 204);
    if (p === "/auth/v1/user" && req.method === "PUT") { const u = users.get(me); if (!u) return send(res, 401, { message: "JWT required" }); if (b.data) u.meta = { ...(u.meta || {}), ...b.data }; if (b.password) u.pw = b.password; return send(res, 200, { id: u.id, email: u.email, user_metadata: u.meta }); }
    // rpc
    if (p === "/rest/v1/rpc/beach_view") { const s = beach.get(String(b.c).toUpperCase()); return send(res, 200, s ? { data: s.data, updated: s.updated } : null); }
    if (p === "/rest/v1/rpc/beach_publish") { if (!me) return send(res, 401, { message: "Sign in to share a match live" }); if (b.c) { const s = beach.get(String(b.c).toUpperCase()); if (!s || s.owner !== me) return send(res, 400, { message: "That link isn't yours to update" }); s.data = b.d; s.updated = now(); return send(res, 200, String(b.c).toUpperCase()); } const k = uid().replace(/[^a-z0-9]/gi, "").slice(0, 7).toUpperCase(); beach.set(k, { owner: me, data: b.d, updated: now() }); return send(res, 200, k); }
    if (p === "/rest/v1/rpc/beach_unshare") { const s = beach.get(String(b.c).toUpperCase()); if (s && s.owner === me) beach.delete(String(b.c).toUpperCase()); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/join_team" && me && users.get(me)?.band === "13-17" && invites.get(String(b.invite).toUpperCase())?.role !== "viewer") return send(res, 400, { message: "Coach accounts are for adults. Ask your coach for the team's view-only code (players and families)." });
    if (p === "/rest/v1/rpc/join_team") { if (!me) return send(res, 401, { message: "Sign in first" }); const inv = invites.get(String(b.invite).toUpperCase()); if (!inv) return send(res, 400, { message: "That code doesn't match a team" }); if (!members.some((m) => m.team_id === inv.team_id && m.user_id === me)) members.push({ team_id: inv.team_id, user_id: me, role: inv.role, email: users.get(me).email, joined_at: now(), status: inv.role === "viewer" ? "active" : "pending" }); return send(res, 200, inv.team_id); }
    if (p === "/rest/v1/rpc/team_decide_member") { if (!members.some((m) => m.team_id === b.t && m.user_id === me && m.role === "owner")) return send(res, 400, { message: "Only the team's owner can approve coaches" }); const i = members.findIndex((m) => m.team_id === b.t && m.user_id === b.uid && m.status === "pending"); if (i >= 0) { if (b.approve) members[i].status = "active"; else members.splice(i, 1); } return send(res, 200, null); }
    // version 32: contact form, one code box, coverage
    if (p === "/rest/v1/rpc/support_send") { if (b.trap) return send(res, 200, null); const e = String(b.email || "").trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return send(res, 400, { message: "Add an email address we can reply to." }); if (String(b.msg || "").trim().length < 5) return send(res, 400, { message: "Add a message." });
      if (support.filter((m) => m.email === e && Date.now() - Date.parse(m.created_at) < 3600e3).length >= 5) return send(res, 400, { message: "Too many messages just now. Try again in an hour, or email support@getfloorcall.com." });
      support.push({ id: uid(), created_at: now(), user_id: me || null, name: String(b.who || "").trim(), email: e, topic: ["question", "bug", "billing", "club", "privacy", "idea"].includes(b.topic) ? b.topic : "question", message: String(b.msg).trim(), site: b.site || null, status: "open" }); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/admin_support") return admins.has(me) ? send(res, 200, [...support].reverse().sort((a, c) => (a.status === "open" ? 0 : 1) - (c.status === "open" ? 0 : 1))) : send(res, 400, { message: "Admins only" });
    if (p === "/rest/v1/rpc/admin_support_done") { if (!admins.has(me)) return send(res, 400, { message: "Admins only" }); const m = support.find((x) => x.id === b.mid); if (m) m.status = b.done === false ? "open" : "done"; return send(res, 200, null); }
    if (p === "/rest/v1/rpc/redeem_code") { if (!me) return send(res, 401, { message: "Sign in first." }); const c = String(b.invite || "").trim().toUpperCase(); const inv = invites.get(c);
      if (inv) { if (!members.some((m) => m.team_id === inv.team_id && m.user_id === me)) members.push({ team_id: inv.team_id, user_id: me, role: inv.role, email: users.get(me).email, joined_at: now(), status: inv.role === "viewer" ? "active" : "pending" }); return send(res, 200, { kind: "team", id: inv.team_id, name: teams.get(inv.team_id)?.name || "", role: inv.role }); }
      const a = [...L.athletes.values()].find((y) => y.code === c); if (a) { if (!L.access.some((x) => x.athlete_id === a.id && x.user_id === me)) L.access.push({ athlete_id: a.id, user_id: me, role: (b.as_role || users.get(me)?.meta?.kind) === "parent" ? "parent" : "athlete", joined_at: now() }); return send(res, 200, { kind: "lessons", id: a.id, name: a.name }); }
      return send(res, 400, { message: "That code doesn't match. Check it with your coach or trainer." }); }
    if (p === "/rest/v1/rpc/my_coverage") { if (!me) return send(res, 200, { teams: [], lessons: [] });
      return send(res, 200, { teams: members.filter((m) => m.user_id === me && (m.status || "active") === "active").map((m) => ({ id: m.team_id, name: teams.get(m.team_id)?.name || "", role: m.role })),
        lessons: L.access.filter((x) => x.user_id === me).map((x) => { const a = L.athletes.get(x.athlete_id); return { athlete: a?.name, trainer: users.get(a?.trainer)?.meta?.name || "Your trainer" }; }) }); }
    // version 33: badges and drill picks
    const onTeam = (t, roles) => members.some((m) => m.team_id === t && m.user_id === me && (m.status || "active") === "active" && (!roles || roles.includes(m.role)));
    if (p === "/rest/v1/rpc/team_badges") return send(res, 200, !onTeam(b.t) ? [] : members.filter((m) => m.team_id === b.t && m.role !== "viewer").map((m) => ({ user_id: m.user_id, role: m.role, badge: admins.has(m.user_id) ? "admin" : coachVerify.get(m.user_id)?.status === "approved" || (!coachVerify.get(m.user_id) && coachOk(m.user_id) && m.role === "owner") ? "verified" : m.role === "coach" && (m.status || "active") === "active" ? "assistant" : m.role === "owner" ? "not" : null })));
    if (p === "/rest/v1/rpc/team_pick_drill") { if (!onTeam(b.t, ["owner", "coach"])) return send(res, 400, { message: "Only the team's coaches pick drills." }); const i = drillPicks.findIndex((x) => x.team_id === b.t && x.drill_id === b.drill); if (i >= 0) drillPicks.splice(i, 1); if (b.pick) drillPicks.push({ team_id: b.t, drill_id: b.drill, note: b.note || null, at: now() }); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/team_drill_list") return send(res, 200, onTeam(b.t) ? drillPicks.filter((x) => x.team_id === b.t).reverse().map((x) => ({ drill: x.drill_id, note: x.note, at: x.at })) : []);
    if (p === "/rest/v1/rpc/my_drill_picks") return send(res, 200, drillPicks.filter((x) => members.some((m) => m.team_id === x.team_id && m.user_id === me && (m.status || "active") === "active")).reverse().map((x) => ({ team: teams.get(x.team_id)?.name || "", drill: x.drill_id, note: x.note, at: x.at })));
    // ---- benchmarks (version 46): team totals in, percentiles out once 15 teams share ----
    if (p === "/rest/v1/rpc/bench_submit") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Only the team's coaches can share its totals." }); benchTotals.set(b.t, { bucket: b.b, sets: b.n, m: b.m }); return send(res, 204); }
    if (p === "/rest/v1/rpc/bench_stop") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Only the team's coaches can change this." }); benchTotals.delete(b.t); return send(res, 204); }
    if (p === "/rest/v1/rpc/bench_get") {
      const g = [...benchTotals.values()].filter((x) => x.bucket === b.b && x.sets >= 12);
      if (g.length < 15) return send(res, 200, { n: g.length });
      const q = (xs, f) => { const s2 = xs.slice().sort((a, c) => a - c), i = f * (s2.length - 1), lo = Math.floor(i); return s2[lo] + (s2[Math.min(lo + 1, s2.length - 1)] - s2[lo]) * (i - lo); };
      const m = {}; for (const k of new Set(g.flatMap((x) => Object.keys(x.m)))) { const xs = g.map((x) => x.m[k]).filter((v) => typeof v === "number"); if (xs.length >= 15) m[k] = { n: xs.length, p10: q(xs, 0.1), p25: q(xs, 0.25), p50: q(xs, 0.5), p75: q(xs, 0.75), p90: q(xs, 0.9) }; }
      return send(res, 200, { n: g.length, m });
    }
    if (p === "/__mock/bench") { for (let i = 0; i < (b.teams || 0); i++) benchTotals.set("bench-fake-" + i, { bucket: b.bucket, sets: 20, m: { hitting: 0.1 + i * 0.01, sideOut: 0.45 + i * 0.01, passAvg: 1.6 + i * 0.03 } }); return send(res, 200, { n: benchTotals.size, saw: [...benchTotals.entries()].filter(([k]) => !k.startsWith("bench-fake")).map(([k, v]) => ({ team: k, ...v })) }); }
    // ---- notes from coaches (version 34) ----
    if (p.startsWith("/rest/v1/rpc/team_note") || p === "/rest/v1/rpc/my_notes" || p === "/rest/v1/rpc/note_read" || p === "/rest/v1/rpc/team_link_member" || p === "/rest/v1/rpc/team_member_links") {
      const staff = (t) => canEdit(t, me), linked = (t) => noteLinks.filter((x) => x.team_id === t && x.user_id === me).map((x) => x.player_id);
      const visible = (n) => staff(n.team_id) || (isMember(n.team_id, me) && (n.audience === "team" || n.players.some((x) => linked(n.team_id).includes(x))));
      const view = (n) => ({ id: n.id, kind: n.kind, about: n.about, match_id: n.match_id, title: n.title, body: n.body, audience: n.audience, players: staff(n.team_id) ? n.players : n.players.filter((x) => linked(n.team_id).includes(x)), group: n.group, by: n.by, at: n.at, edited: n.edited, read: n.reads.has(me), reads: staff(n.team_id) ? n.reads.size : null, team: teams.get(n.team_id)?.name, team_id: n.team_id });
      if (p === "/rest/v1/rpc/team_note_save") {
        if (!staff(b.t)) return send(res, 400, { message: "Only the team's coaches write notes." });
        if (!String(b.bo || "").trim()) return send(res, 400, { message: "Write the note first." });
        if (b.aud === "players" && !(b.ps || []).length) return send(res, 400, { message: "Pick at least one player." });
        const u = [...users.values()].find((x) => x.id === me), fields = { kind: b.k || "general", about: (b.ab || "").trim() || null, match_id: b.mid || null, title: (b.ti || "").trim() || null, body: b.bo.trim(), audience: b.aud || "team", players: b.aud === "players" ? b.ps : [], group: b.aud === "players" ? b.grp || null : null };
        if (b.nid) { const n = notes.find((x) => x.id === b.nid && x.team_id === b.t); if (!n) return send(res, 400, { message: "That note is gone." }); Object.assign(n, fields, { edited: now() }); n.reads = new Set(); return send(res, 200, n.id); }
        const n = { id: "nt-" + Math.random().toString(36).slice(2, 10), team_id: b.t, by: u?.meta?.name || (u?.email || "Coach").split("@")[0], at: now(), edited: null, reads: new Set(), ...fields }; notes.push(n); return send(res, 200, n.id);
      }
      if (p === "/rest/v1/rpc/team_note_delete") { if (!staff(b.t)) return send(res, 400, { message: "Only the team's coaches delete notes." }); const i = notes.findIndex((x) => x.id === b.nid); if (i >= 0) notes.splice(i, 1); return send(res, 200, null); }
      if (p === "/rest/v1/rpc/team_notes_list") return send(res, 200, notes.filter((n) => n.team_id === b.t && visible(n)).sort((x, y) => y.at.localeCompare(x.at)).map(view));
      if (p === "/rest/v1/rpc/my_notes") return send(res, 200, notes.filter(visible).sort((x, y) => y.at.localeCompare(x.at)).map(view));
      if (p === "/rest/v1/rpc/note_read") { const n = notes.find((x) => x.id === b.nid); if (n && visible(n)) n.reads.add(me); return send(res, 200, null); }
      if (p === "/rest/v1/rpc/team_link_member") { if (!staff(b.t)) return send(res, 400, { message: "Only the team's coaches link players." }); for (let i = noteLinks.length - 1; i >= 0; i--) if (noteLinks[i].team_id === b.t && noteLinks[i].user_id === b.u) noteLinks.splice(i, 1); (b.ps || []).forEach((x) => noteLinks.push({ team_id: b.t, user_id: b.u, player_id: x })); return send(res, 200, null); }
      if (p === "/rest/v1/rpc/team_member_links") { if (!staff(b.t)) return send(res, 200, []); return send(res, 200, members.filter((m) => m.team_id === b.t && m.role === "viewer" && m.status !== "pending").map((m) => ({ user_id: m.user_id, email: m.email, role: m.role, players: noteLinks.filter((x) => x.team_id === b.t && x.user_id === m.user_id).map((x) => x.player_id) }))); }
    }
    // ---- AI limits (version 35) ----
    if (p === "/rest/v1/rpc/my_ai") { const g = aiGrants.get(me); return send(res, 200, { used: 0, limit: g?.limit ?? null, own_key: !!g?.own_key || admins.has(me) }); }
    if (p === "/rest/v1/rpc/admin_ai_list" || p === "/rest/v1/rpc/admin_ai_grant") {
      if (!admins.has(me)) return send(res, 400, { message: "Admins only." });
      if (p.endsWith("grant")) { const u = [...users.values()].find((x) => x.email === String(b.em).toLowerCase()); if (!u) return send(res, 400, { message: "No account with that email." });
        if (b.lim == null && !b.own) aiGrants.delete(u.id); else aiGrants.set(u.id, { email: u.email, limit: b.lim, own_key: !!b.own, note: b.why || null, at: now() }); }
      return send(res, 200, [...aiGrants.values()].map((g) => ({ ...g, today: 0 })));
    }
    // ---- support tools (version 36) ----
    if (p === "/rest/v1/rpc/admin_account") { if (!admins.has(me)) return send(res, 400, { message: "Admins only." }); const u = [...users.values()].find((x) => x.email === String(b.em).trim().toLowerCase()); if (!u) return send(res, 200, null);
      return send(res, 200, { id: u.id, email: u.email, created: now(), confirmed: now(), last_sign_in: now(), name: u.meta?.name || null, kind: u.meta?.kind || null, terms: u.meta?.terms_version || null, admin: admins.has(u.id), verify: coachVerify.get(u.id)?.status || null,
        teams: members.filter((m) => m.user_id === u.id).map((m) => ({ id: m.team_id, name: teams.get(m.team_id)?.name || "", role: m.role, status: m.status || "active", owner: [...users.values()].find((x) => x.id === teams.get(m.team_id)?.owner)?.email || "", members: members.filter((x) => x.team_id === m.team_id).length })), lessons: 0, ai: null, ai_today: 0 }); }
    if (p === "/rest/v1/rpc/admin_transfer_team" || p === "/rest/v1/rpc/team_transfer") {
      const t = teams.get(b.t); if (!t) return send(res, 400, { message: "No such team." });
      let nu;
      if (p.endsWith("admin_transfer_team")) { if (!admins.has(me)) return send(res, 400, { message: "Admins only." }); nu = [...users.values()].find((x) => x.email === String(b.em).trim().toLowerCase())?.id; if (!nu) return send(res, 400, { message: "No account with that email. They need to sign up first." }); }
      else { if (t.owner !== me) return send(res, 400, { message: "Only the team's owner can hand it over." }); if (!members.some((m) => m.team_id === b.t && m.user_id === b.u && m.role === "coach")) return send(res, 400, { message: "Pick a coach who is already on this team." }); nu = b.u; }
      const old = t.owner; t.owner = nu; members.forEach((m) => { if (m.team_id === b.t && m.user_id === old) m.role = "coach"; });
      const nm = members.find((m) => m.team_id === b.t && m.user_id === nu); if (nm) { nm.role = "owner"; nm.status = "active"; } else members.push({ team_id: b.t, user_id: nu, role: "owner", email: [...users.values()].find((x) => x.id === nu)?.email, joined_at: now(), status: "active" });
      return send(res, 200, null);
    }
    // ---- own Academy drills (version 37) ----
    if (p === "/rest/v1/rpc/custom_drill_save") { if (!me) return send(res, 400, { message: "Sign in to save drills." }); if (!String(b.dat?.name || "").trim()) return send(res, 400, { message: "Give the drill a name." });
      if (b.did) { const r = customDrills.find((x) => x.id === b.did && x.owner === me); if (!r) return send(res, 400, { message: "That drill is gone." }); r.area = b.ar; r.data = b.dat; r.at = Date.now(); return send(res, 200, r.id); }
      const r = { id: "cd" + Math.random().toString(36).slice(2, 10), owner: me, area: b.ar, data: b.dat, at: Date.now() }; customDrills.push(r); return send(res, 200, r.id); }
    if (p === "/rest/v1/rpc/custom_drill_delete") { const i = customDrills.findIndex((x) => x.id === b.did && x.owner === me); if (i >= 0) { customDrills.splice(i, 1); for (let j = drillPicks.length - 1; j >= 0; j--) if (drillPicks[j].drill_id === "c:" + b.did) drillPicks.splice(j, 1); } return send(res, 200, null); }
    if (p === "/rest/v1/rpc/my_custom_drills") return send(res, 200, customDrills.filter((x) => x.owner === me).sort((a2, b2) => b2.at - a2.at).map((x) => ({ id: x.id, area: x.area, data: x.data })));
    if (p === "/rest/v1/rpc/picked_custom_drills") { const myTeams = members.filter((m) => m.user_id === me).map((m) => m.team_id);
      return send(res, 200, customDrills.filter((c) => c.owner !== me && drillPicks.some((pk) => myTeams.includes(pk.team_id) && pk.drill_id === "c:" + c.id)).map((x) => ({ id: x.id, area: x.area, data: x.data }))); }
    if (p === "/rest/v1/rpc/coach_status") { if (admins.has(me)) return send(res, 200, { status: "approved", admin: true }); const c = coachVerify.get(me); return send(res, 200, c ? { status: c.status, name: c.name, org: c.org } : { status: coachOk(me) ? "approved" : "none" }); }
    if (p === "/rest/v1/rpc/coach_request" && users.get(me)?.band === "13-17") return send(res, 400, { message: "Coach accounts are for adults. Players and families follow their team with the view-only code from their coach." });
    if (p === "/rest/v1/rpc/coach_request") { if (String(b.name || "").trim().length < 2 || String(b.org || "").trim().length < 2) return send(res, 400, { message: "Add your name and your school or club." }); const cur = coachVerify.get(me); if (cur?.status !== "approved") coachVerify.set(me, { user_id: me, email: users.get(me).email, name: b.name, org: b.org, title: b.title, phone: b.phone, status: "pending", at: now() }); return send(res, 200, coachVerify.get(me).status); }
    // FloorCall Lessons (version 31): mirrors the lesson_* functions in schema.sql
    if (p.startsWith("/rest/v1/rpc/lesson_") || p === "/rest/v1/rpc/my_lessons") {
      const fn = p.slice("/rest/v1/rpc/".length), bad = (m) => send(res, 400, { message: m });
      const code6 = () => Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
      const mineA = (id) => { const a = L.athletes.get(id); return a && a.trainer === me ? a : null; };
      const mineS = (id) => { const x = L.sessions.get(id); return x && x.trainer === me ? x : null; };
      const myAthletes = () => L.access.filter((x) => x.user_id === me).map((x) => x.athlete_id);
      const trainerName = (u) => users.get(u)?.meta?.name || "Your trainer";
      const pending = (sid) => L.requests.filter((q) => q.session_id === sid && q.status === "pending").length;
      if (fn === "lesson_public") { const x = [...L.sessions.values()].find((y) => y.public && y.code === String(b.c).trim().toUpperCase()); return send(res, 200, x ? { title: x.title, starts: x.starts, minutes: x.minutes, place: x.place, focus: x.focus, price: x.price, shared_note: x.shared_note, spots: x.capacity == null ? null : Math.max(x.capacity - x.athletes.length - pending(x.id), 0), trainer: trainerName(x.trainer), status: x.status } : null); }
      if (fn === "lesson_signup") { const x = [...L.sessions.values()].find((y) => y.public && y.code === String(b.c).trim().toUpperCase() && y.status === "scheduled" && y.starts > new Date().toISOString()); if (!x) return bad("Sign-ups for this clinic are closed."); if (String(b.who || "").trim().length < 2 || String(b.contact || "").trim().length < 5) return bad("Add the player's name and a parent's email or phone."); if (x.capacity != null && x.athletes.length + pending(x.id) >= x.capacity) return bad("This clinic is full."); L.requests.push({ id: uid(), session_id: x.id, name: String(b.who).trim(), contact: String(b.contact).trim(), note: b.note || null, status: "pending", created_at: now() }); return send(res, 200, null); }
      if (!me) return send(res, 401, { message: "Sign in first." });
      if (fn === "lesson_trainer_data") { const S = [...L.sessions.values()].filter((x) => x.trainer === me).sort((a, c) => a.starts.localeCompare(c.starts)); const ids = new Set(S.map((x) => x.id));
        return send(res, 200, { athletes: [...L.athletes.values()].filter((a) => a.trainer === me).sort((a, c) => a.name.localeCompare(c.name)).map((a) => ({ ...a, joined: L.access.filter((x) => x.athlete_id === a.id).map((x) => ({ role: x.role, email: users.get(x.user_id)?.email })) })),
          sessions: S, roster: [...L.roster.values()].filter((r) => ids.has(r.session_id)), requests: L.requests.filter((q) => ids.has(q.session_id) && q.status === "pending"), verified: coachOk(me) }); }
      if (fn === "lesson_save_athlete") { const a = b.a || {}; if (!coachOk(me)) return bad("Verify your coach account first: FloorCall checks every trainer before they add athletes."); if (!String(a.name || "").trim()) return bad("Add the athlete's name."); const cur = L.athletes.get(a.id); if (cur && cur.trainer !== me) return bad("Not your athlete."); L.athletes.set(a.id, { ...(cur || { code: null, created_at: now() }), id: a.id, trainer: me, name: String(a.name).trim().slice(0, 80), grad: a.grad || null, position: a.position || null, club: a.club || null, contact: a.contact || null, notes: a.notes || null, updated_at: now() }); return send(res, 200, null); }
      if (fn === "lesson_delete_athlete") { if (mineA(b.aid)) { L.athletes.delete(b.aid); for (const x of L.sessions.values()) if (x.trainer === me) x.athletes = x.athletes.filter((i) => i !== b.aid); L.access = L.access.filter((x) => x.athlete_id !== b.aid); for (const [k, r] of L.roster) if (r.athlete_id === b.aid) L.roster.delete(k); } return send(res, 200, null); }
      if (fn === "lesson_invite") { const a = mineA(b.aid); if (!a) return bad("Not your athlete."); if (!a.code || b.fresh) a.code = code6(); return send(res, 200, a.code); }
      if (fn === "lesson_save_session") { const x = b.x || {}; if (!coachOk(me)) return bad("Verify your coach account first."); const cur = L.sessions.get(x.id); if (cur && cur.trainer !== me) return bad("Not your session.");
        const pub = !!x.public; L.sessions.set(x.id, { id: x.id, trainer: me, starts: new Date(x.starts).toISOString(), minutes: +x.minutes || 60, kind: x.kind || "private", title: x.title || null, place: x.place || null, capacity: x.capacity === "" || x.capacity == null ? null : +x.capacity, focus: x.focus || [], athletes: (x.athletes || []).filter((i) => mineA(i)), open: !!x.open, public: pub, code: cur?.code || (pub ? code6() : null), price: x.price || null, notes: x.notes || null, shared_note: x.shared_note || null, status: x.status || "scheduled", created_at: cur?.created_at || now(), updated_at: now() }); return send(res, 200, null); }
      if (fn === "lesson_delete_session") { if (mineS(b.sid)) { L.sessions.delete(b.sid); for (const [k, r] of L.roster) if (r.session_id === b.sid) L.roster.delete(k); } return send(res, 200, null); }
      if (fn === "lesson_save_roster") { if (!mineS(b.sid) || !mineA(b.aid)) return bad("Not your session."); L.roster.set(b.sid + "|" + b.aid, { session_id: b.sid, athlete_id: b.aid, reps: b.reps || {}, attended: b.attended ?? null, paid: !!b.paid, updated_at: now() }); return send(res, 200, null); }
      if (fn === "lesson_request_decide") { const q = L.requests.find((r) => r.id === b.rid); const x = q && mineS(q.session_id); if (!x) return bad("Not your clinic."); q.status = b.accept ? "accepted" : "declined"; if (!b.accept) return send(res, 200, null); const aid = "la_" + uid(); L.athletes.set(aid, { id: aid, trainer: me, name: q.name, contact: q.contact, code: null, created_at: now(), updated_at: now() }); x.athletes.push(aid); return send(res, 200, aid); }
      if (fn === "lesson_join") { const a = [...L.athletes.values()].find((y) => y.code && y.code === String(b.invite).trim().toUpperCase()); if (!a) return bad("That code doesn't match. Check it with your trainer."); L.access = L.access.filter((x) => !(x.athlete_id === a.id && x.user_id === me)); L.access.push({ athlete_id: a.id, user_id: me, role: b.as_role === "parent" ? "parent" : "athlete", joined_at: now() }); return send(res, 200, a.name); }
      if (fn === "my_lessons") { const mine = myAthletes(), trainers = new Set(mine.map((i) => L.athletes.get(i)?.trainer)); const t = new Date().toISOString();
        return send(res, 200, { athletes: L.access.filter((x) => x.user_id === me).map((x) => { const a = L.athletes.get(x.athlete_id); return { id: a.id, name: a.name, role: x.role, trainer: trainerName(a.trainer) }; }),
          sessions: [...L.sessions.values()].filter((x) => x.status !== "canceled" && (x.athletes.some((i) => mine.includes(i)) || (x.open && x.starts > t && trainers.has(x.trainer)))).sort((a, c) => a.starts.localeCompare(c.starts))
            .map((x) => ({ id: x.id, starts: x.starts, minutes: x.minutes, kind: x.kind, title: x.title, place: x.place, focus: x.focus, shared_note: x.shared_note, status: x.status, price: x.price, mine: x.athletes.filter((i) => mine.includes(i)), spots: x.capacity == null ? null : Math.max(x.capacity - x.athletes.length, 0), open: x.open })),
          roster: [...L.roster.values()].filter((r) => mine.includes(r.athlete_id)).map(({ session_id, athlete_id, reps, attended, paid }) => ({ session_id, athlete_id, reps, attended, paid })) }); }
      if (fn === "lesson_book") { if (!myAthletes().includes(b.aid)) return bad("Not your athlete."); const x = L.sessions.get(b.sid); if (!x || x.trainer !== L.athletes.get(b.aid).trainer) return bad("That session isn't available."); const t = new Date().toISOString();
        if (b.join_it !== false) { if (!x.open || x.status !== "scheduled" || x.starts < t) return bad("That session isn't open for booking."); if (x.capacity != null && x.athletes.length >= x.capacity && !x.athletes.includes(b.aid)) return bad("That session is full."); x.athletes = [...x.athletes.filter((i) => i !== b.aid), b.aid]; }
        else { if (x.starts < t) return bad("That session has already started."); x.athletes = x.athletes.filter((i) => i !== b.aid); } return send(res, 200, null); }
      return send(res, 404, { message: "no such function " + fn });
    }
    const pubEvents = (ev) => (ev || []).filter((e) => e.t !== "TAG");
    const pubUrl = (u) => (typeof u === "string" && /^https?:\/\//.test(u) ? u : null);
    const pubPlayer = (d) => ({ id: d.id, num: d.num, pos: d.pos, first: d.hidePublic ? "" : d.first || "", last: d.hidePublic ? "" : (d.last || "").slice(0, 1), photo: d.hidePublic ? null : pubUrl(d.photo) });
    const pubMatch = (m) => m && ({ id: m.id, opp: m.opp, date: m.date, event: m.event, status: m.status, kind: m.kind, bestOf: m.bestOf, setTo: m.setTo, cap: m.cap, scrim: m.scrim, oppLogo: pubUrl(m.oppLogo), oppRoster: m.oppRoster });
    if (p === "/rest/v1/rpc/recruit_seen") { const r = recruits.get(String(b.share).toUpperCase()); if (r) { r.views = (r.views || 0) + 1; r.last_viewed = new Date().toISOString(); } return send(res, 200, null); }
    // stats helper links (version 38; all-day in 39)
    const helperMatch = (h, R) => { const ms = R.filter((r) => r.store === "matches" && (r.id === h.match_id || (h.day && r.u >= h.created))).sort((a, b) => b.u - a.u);
      return h.day ? ms.find((r) => r.data.status === "live") || ms[0] : ms.find((r) => r.id === h.match_id); };
    if (p === "/rest/v1/rpc/helper_create") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Only the team's coaches can send a helper link." }); if (!records.get("matches|" + b.m)) return send(res, 400, { message: "Sync the match first, then send the link." });
      for (const [k, h] of helpers) if (h.team_id === b.t && (h.match_id === b.m || h.day || b.all_day)) helpers.delete(k);
      const c = "H" + Math.random().toString(36).slice(2, 11).toUpperCase().padEnd(9, "X").replace(/[01IO]/g, "Z"); helpers.set(c, { code: c, team_id: b.t, match_id: b.m, mode: b.md, name: String(b.who || "").slice(0, 40), day: !!b.all_day, created: Date.now(), last_at: null, expires_at: new Date(Date.now() + 36e5 * 36).toISOString() });
      return send(res, 200, { code: c, mode: b.md, day: !!b.all_day, name: String(b.who || "").slice(0, 40) }); }
    if (p === "/rest/v1/rpc/helper_status") { if (!canEdit(b.t, me)) return send(res, 200, null); const h = [...helpers.values()].find((x) => x.team_id === b.t && (x.match_id === b.m || x.day)); return send(res, 200, h || null); }
    if (p === "/rest/v1/rpc/helper_stop") { for (const [k, h] of helpers) if (h.team_id === b.t && (h.match_id === b.m || h.day)) helpers.delete(k); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/helper_open") {
      const h = helpers.get(String(b.c).toUpperCase()); if (!h) return send(res, 200, null);
      const R = [...records.values()].filter((r) => r.team_id === h.team_id && !r.deleted), tr = R.find((r) => r.store === "teams" && r.id === h.team_id), mr = helperMatch(h, R);
      return send(res, 200, { mode: h.mode, name: h.name, day: !!h.day, team: tr && { name: tr.data.name, color: tr.data.color }, match: mr ? pubMatch(mr.data) : null,
        logs: R.filter((r) => r.store === "logs" && r.data.matchId === mr?.id).map((r) => ({ device: r.data.device, events: pubEvents(r.data.events) })), players: R.filter((r) => r.store === "players" && r.data.active !== false).map((r) => pubPlayer(r.data)), at: new Date().toISOString() });
    }
    if (p === "/rest/v1/rpc/helper_push") {
      const h = helpers.get(String(b.c).toUpperCase()); if (!h) return send(res, 400, { message: "This helper link isn't active. Ask the coach for a new one." });
      const mid = b.m || h.match_id, mr = records.get("matches|" + mid);
      if (mid !== h.match_id && !(h.day && mr && mr.team_id === h.team_id && mr.u >= h.created)) return send(res, 400, { message: "This helper link is for a different match. Reload the page." });
      if (mr?.data.status === "done") return send(res, 400, { message: "The coach ended this match, so it's saved. Thanks for tracking!" });
      const ok = { points: ["NS", "UP", "TP"], basic: ["NS", "UP", "TP", "OE", "OK", "OA", "K", "TA", "AE", "SA", "SE", "AST", "BS", "BA", "D"], stats: ["K", "TA", "AE", "SA", "SE", "AST", "BS", "BA", "D"] }[h.mode];
      if (!Array.isArray(b.ev) || b.ev.some((e) => !ok.includes(e.t))) return send(res, 400, { message: "Some plays couldn't be saved. Reload the page and try again." });
      const ev = b.ev.map((e) => ({ id: e.id, ts: e.ts, t: e.t, ...(e.p ? { p: e.p } : {}), ...(e.serve ? { serve: e.serve } : {}), ...(h.mode === "stats" ? { ns: true } : {}) })), id = mid + "|helper-" + b.dev, u = Date.now();
      records.set("logs|" + id, { store: "logs", id, team_id: h.team_id, u, deleted: false, updated_at: new Date().toISOString(), data: { id, matchId: mid, device: "helper-" + b.dev, events: ev, by: (h.name || "Stats helper") + " (helper)", job: h.mode === "stats" ? "stats" : "all", seen: u } });
      h.last_at = new Date().toISOString(); return send(res, 200, { saved: ev.length });
    }
    if (p === "/rest/v1/rpc/watch") {
      const s = shares.get(String(b.share).toUpperCase()); if (!s) return send(res, 200, null);
      const R = [...records.values()].filter((r) => r.team_id === s.team_id && !r.deleted);
      const tr = R.find((r) => r.store === "teams" && r.id === s.team_id);
      return send(res, 200, { team: tr && { name: tr.data.name, color: tr.data.color, level: tr.data.level, logo: pubUrl(tr.data.logo) }, match: pubMatch((R.find((r) => r.store === "matches" && r.id === s.match_id) || {}).data) || null,
        logs: R.filter((r) => r.store === "logs" && r.data.matchId === s.match_id).map((r) => pubEvents(r.data.events)), players: R.filter((r) => r.store === "players").map((r) => pubPlayer(r.data)), at: new Date().toISOString() });
    }
    if (p === "/rest/v1/rpc/delete_my_account") {
      if (!me) return send(res, 401, { message: "JWT required" });
      for (const [id, t] of teams) if (t.owner === me) { teams.delete(id); for (const [k, r] of records) if (r.team_id === id) records.delete(k); for (let i = members.length - 1; i >= 0; i--) if (members[i].team_id === id) members.splice(i, 1); }
      for (let i = members.length - 1; i >= 0; i--) if (members[i].user_id === me) members.splice(i, 1);
      users.delete(me); for (const [k, v] of tokens) if (v === me) tokens.delete(k); return send(res, 204);
    }
    if (p === "/auth/v1/settings") return send(res, 200, { mailer_autoconfirm: true, disable_signup: false });
    if (p === "/rest/v1/rpc/schema_version") return send(res, 200, 46);
    if (p === "/rest/v1/rpc/server_time") return send(res, 200, Date.now() + (+process.env.MOCK_CLOCK_SKEW || 0));
    if (p === "/rest/v1/rpc/recruit_view") { const r = recruits.get(String(b.share).toUpperCase()); return send(res, 200, r ? { html: r.html, data: r.data || null, updated_at: r.updated_at } : null); }
    if (p === "/rest/v1/rpc/recruit_board") { const bd = boards.get(String(b.share).toUpperCase()); if (!bd) return send(res, 200, null); const tr = [...records.values()].find((r) => r.store === "teams" && r.id === bd.team_id && !r.deleted);
      return send(res, 200, { team: tr && { name: tr.data.name, level: tr.data.level }, players: [...recruits.values()].filter((r) => r.team_id === bd.team_id && r.data).map((r) => ({ code: r.code, updated_at: r.updated_at, player: r.data.player, profile: { club: r.data.profile?.club, video: r.data.profile?.video }, season: r.data.season, clips: (r.data.clips || []).length })) }); }
    if (p === "/rest/v1/rpc/season_view") {
      const s = seasonShares.get(String(b.share).toUpperCase()); if (!s) return send(res, 200, null);
      const R = [...records.values()].filter((r) => r.team_id === s.team_id && !r.deleted);
      const tr = R.find((r) => r.store === "teams" && r.id === s.team_id), se = R.find((r) => r.store === "seasons" && r.id === s.season_id);
      const ms = R.filter((r) => r.store === "matches" && r.data.seasonId === s.season_id && r.data.kind === "match").map((r) => r.data), ids = new Set(ms.map((m) => m.id));
      return send(res, 200, { team: tr && { name: tr.data.name, level: tr.data.level, color: tr.data.color, logo: pubUrl(tr.data.logo), schedule: tr.data.schedule || [], tournaments: tr.data.tournaments || [], waitRule: tr.data.settings?.waitRule ?? null }, season: se && se.data.name,
        matches: ms.map((m) => ({ id: m.id, opp: m.opp, date: m.date, bestOf: m.bestOf, setTo: m.setTo, cap: m.cap, status: m.status, event: m.event, site: m.site, imported: m.imported ? { season: m.imported.season } : null, tournamentId: m.tournamentId, oppLogo: pubUrl(m.oppLogo), oppRoster: m.oppRoster })),
        logs: R.filter((r) => r.store === "logs" && ids.has(r.data.matchId)).map((r) => ({ matchId: r.data.matchId, events: pubEvents(r.data.events) })),
        scheduleChanges: [...AESST.watches.values()].filter((w) => w.team_id === s.team_id && w.changes).map((w) => ({ tournamentId: w.tournament_id, changes: w.changes, checked: null })),
        players: R.filter((r) => r.store === "players" && r.data.active !== false).map((r) => pubPlayer(r.data)), live: [...shares.values()].filter((x) => x.team_id === s.team_id).map((x) => ({ matchId: x.match_id, code: x.code })),
        practices: R.filter((r) => r.store === "plans" && r.data.status !== "done" && r.data.date >= new Date(Date.now() - 864e5).toISOString().slice(0, 10)).map((r) => ({ id: r.data.id, date: r.data.date, start: r.data.start, title: String(r.data.title || "").slice(0, 80), plan: r.data.share ? (r.data.blocks || []).map((b) => ({ title: String(b.title || "").slice(0, 60), minutes: b.minutes })) : null })).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)), at: new Date().toISOString() });
    }
    if (p === "/rest/v1/app_errors" && req.method === "POST") { if (!b?.message || b.message.length > 300) return send(res, 403, { message: "row-level security" }); appErrors.push({ ...b, uid: me, at: new Date().toISOString() }); return send(res, 201); }
    if (p === "/__mock/errors") return send(res, 200, appErrors);
    if (p === "/rest/v1/rpc/stream_check") { const t = stTeam(b.code); if (!t) return send(res, 200, { ok: false }); const st = stSet(t), used = ST.usage.get(t) || 0, s = stLive(t, b.mid), who = stWho(t, me), canSee = !!s && !!me && used < st.cap;
      return send(res, 200, { ok: true, enabled: st.enabled, full: used >= st.cap, live: !!s, by: s ? users.get(s.user_id)?.meta?.name || "A parent" : null, mine: !!s && s.user_id === me, id: s && (s.user_id === me || canSee) ? s.id : null, whep: canSee ? s.whep : null,
        watch: !me ? "sign-in" : used >= st.cap ? "full" : "ok", stream: !st.enabled ? "off" : used >= st.cap ? "full" : s && s.user_id !== me ? "taken" : who, asked: ST.guardians.get(t + "|" + me) === "pending", team: who === "ok" ? t : null }); }
    if (p === "/rest/v1/rpc/stream_beat") { const s = ST.sessions.find((x) => x.id === b.sid && !x.ended); if (!s) return send(res, 200, { live: false }); ST.usage.set(s.team_id, (ST.usage.get(s.team_id) || 0) + 1); return send(res, 200, { live: true, full: (ST.usage.get(s.team_id) || 0) >= stSet(s.team_id).cap }); }
    if (p === "/rest/v1/rpc/stream_alive") { const s = ST.sessions.find((x) => x.id === b.sid && x.user_id === me); return send(res, 200, !s || s.ended ? { go: false, why: "stopped" } : { go: true }); }
    if (p === "/rest/v1/rpc/stream_guardian_ask") { const t = stTeam(b.code); if (!me || !t) return send(res, 400, { message: "Sign in first" }); if (!ST.guardians.has(t + "|" + me)) ST.guardians.set(t + "|" + me, "pending"); return send(res, 200, ST.guardians.get(t + "|" + me)); }
    if (p === "/rest/v1/rpc/stream_admin") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Coaches only" }); const st = stSet(b.t);
      return send(res, 200, { enabled: st.enabled, cap: st.cap, used: ST.usage.get(b.t) || 0, guardians: [...ST.guardians].filter(([k]) => k.startsWith(b.t + "|")).map(([k, v]) => { const u = users.get(k.split("|")[1]); return { user_id: u.id, status: v, email: u.email, name: u.meta?.name || null }; }),
        live: ST.sessions.filter((x) => x.team_id === b.t && !x.ended).map((x) => ({ id: x.id, match_id: x.match_id, by: users.get(x.user_id)?.meta?.name || users.get(x.user_id)?.email, since: x.at })) }); }
    if (p === "/rest/v1/rpc/stream_set") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Coaches only" }); ST.settings.set(b.t, { ...stSet(b.t), enabled: !!b.on_ }); if (!b.on_) ST.sessions.forEach((x) => { if (x.team_id === b.t) x.ended = true; }); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/stream_guardian_decide") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Coaches only" }); if (b.approve) ST.guardians.set(b.t + "|" + b.uid, "approved"); else ST.guardians.delete(b.t + "|" + b.uid); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/stream_stop") { const s = ST.sessions.find((x) => x.id === b.sid); if (s && s.user_id !== me && !canEdit(s.team_id, me)) return send(res, 400, { message: "Only the person streaming or the team's coaches can stop it." }); if (s) s.ended = true; return send(res, 200, null); }
    // plans and billing (version 45): a pretend Stripe that takes the payment at once and tells the server
    if (p === "/rest/v1/rpc/my_billing") { if (!me) return send(res, 401, { message: "Sign in" });
      return send(res, 200, { teams: [...BILL.plans].filter(([t]) => isMember(t, me)).map(([team, x]) => ({ team, ...x })), me: BILL.me.get(me) || [], subs: BILL.subs.get(me) || [], customer: BILL.customers.has(me) }); }
    if (p === "/functions/v1/billing") {
      if (b.ping) return send(res, 200, { ok: true, prices: ["club_year", "player_month", "player_year", "team_month", "team_year", "trainer_month", "trainer_year"] });
      if (!me) return send(res, 401, { error: "Sign in first." });
      if (b.action === "checkout") {
        const teams = b.plan === "team" || b.plan === "club" ? b.teams || [] : [];
        if (teams.some((t) => !canEdit(t, me))) return send(res, 403, { error: "Only a team's coaches can buy its plan." });
        BILL.last = { ...b, me };
        return send(res, 200, { url: `http://${req.headers.host}/__mock/stripe-checkout?d=${encodeURIComponent(JSON.stringify({ plan: b.plan, period: b.period, teams, back: b.back, me }))}` });
      }
      if (b.action === "portal") return BILL.customers.has(me) ? send(res, 200, { url: b.back }) : send(res, 404, { error: "There's no billing on this account yet." });
      return send(res, 400, { error: "Unknown action." });
    }
    if (p === "/__mock/stripe-checkout") {
      const d = JSON.parse(new URL(req.url, "http://x").searchParams.get("d")), until = new Date(Date.now() + (d.period === "month" ? 31 : 366) * 864e5).toISOString().slice(0, 10);
      if (d.plan === "team" || d.plan === "club") d.teams.forEach((t) => BILL.plans.set(t, { plan: d.plan, until })); else BILL.me.set(d.me, [...(BILL.me.get(d.me) || []), { plan: d.plan, until }]);
      BILL.subs.set(d.me, [...(BILL.subs.get(d.me) || []), { plan: d.plan, period: d.period, status: "active", until, cancel: false, quantity: d.teams.length || 1, teams: d.teams }]); BILL.customers.add(d.me);
      const back = new URL(d.back); back.searchParams.set("billing", "done");
      res.writeHead(302, { location: back.href, "access-control-allow-origin": "*" }); return res.end();
    }
    if (p === "/__mock/billing") return send(res, 200, BILL.last);
    if (p === "/functions/v1/stream") {
      if (b.ping) return send(res, 200, { ok: true });
      if (!me) return send(res, 401, { error: "Sign in to stream." });
      if (b.action === "start") { const t = stTeam(b.code); const who = t ? stWho(t, me) : "none"; if (who !== "ok") return send(res, 403, { error: "You can't stream this match.", why: who }); if (stLive(t, b.match_id)) return send(res, 403, { error: "Someone is already streaming this match." });
        const id = "st" + uid(); ST.sessions.push({ id, team_id: t, match_id: b.match_id, user_id: me, whep: "mock:whep/" + id, at: now() }); return send(res, 200, { id, whip: "mock:whip/" + id }); }
      if (b.action === "stop") { const s = ST.sessions.find((x) => x.id === b.id); if (s && (s.user_id === me || canEdit(s.team_id, me))) s.ended = true; return send(res, 200, {}); }
      return send(res, 400, { error: "Unknown action." });
    }
    if (p === "/functions/v1/notify") {
      if (b.action === "key") return send(res, 200, { key: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U", v: 46 });
      if (b.action === "subscribe") { if (!me) return send(res, 401, { error: "Sign in to turn on notifications." }); const s = seasonShares.get(String(b.code).toUpperCase()); if (!s) return send(res, 404, { error: "That team page isn't shared anymore." }); if (!b.sub?.endpoint) return send(res, 400, { error: "bad" }); pushSubs.set(b.sub.endpoint, { endpoint: b.sub.endpoint, team_id: s.team_id, starts: b.starts !== false, finals: b.finals !== false, sets: b.sets === true, player: b.player || null, user_id: me }); return send(res, 200, { ok: true }); }
      if (b.action === "unsubscribe") { pushSubs.delete(b.endpoint); return send(res, 200, { ok: true }); }
      if (b.action === "send") {
        if (!me || !canEdit(b.team_id, me)) return send(res, 403, { error: "Only the team's coaches can send notifications." });
        const k = b.match_id + ":" + b.kind + (b.kind === "set" ? ":" + b.set : ""); if (pushSent.has(k)) return send(res, 200, { sent: 0, duplicate: true }); pushSent.add(k);
        let to;
        if (b.kind === "duty") { // each family only its own player's job: followers of that player, or accounts linked to them
          const pids = Object.keys(b.lines || {}), out = [];
          for (const x of pushSubs.values()) { if (x.team_id !== b.team_id) continue; const mine = pids.filter((pid) => x.player === pid || noteLinks.some((l) => l.team_id === b.team_id && l.player_id === pid && l.user_id === x.user_id)); if (mine.length) out.push({ ...x, lines: mine.map((pid) => b.lines[pid]) }); }
          to = out;
        } else if (b.kind === "note") { // only the accounts the note is for (the players' linked accounts, or the team)
          const n = notes.find((x) => x.id === b.match_id && x.team_id === b.team_id); if (!n) return send(res, 404, { error: "That note is gone." });
          const who = new Set(n.audience === "players" ? noteLinks.filter((l) => l.team_id === b.team_id && n.players.includes(l.player_id)).map((l) => l.user_id) : members.filter((m) => m.team_id === b.team_id && m.status !== "pending").map((m) => m.user_id));
          to = [...pushSubs.values()].filter((x) => x.team_id === b.team_id && who.has(x.user_id));
        } else to = [...pushSubs.values()].filter((x) => x.team_id === b.team_id && (b.kind === "post" || (b.kind === "start" ? x.starts : b.kind === "set" ? x.sets : x.finals)));
        pushes.push({ kind: b.kind, set: b.set, users: to.map((x) => x.user_id), lines: to.map((x) => x.lines), players: to.map((x) => x.player), title: b.title, body: b.body, base: b.base, match_id: b.match_id, to: to.length, bodies: to.map((x) => (x.player && b.lines?.[x.player] ? b.lines[x.player] + " · " : "") + b.body) });
        return send(res, 200, { sent: to.length });
      }
      return send(res, 400, { error: "Unknown action." });
    }
    if (p === "/functions/v1/tourney") { tourneyMock(b, me, res); return; }
    if (p === "/__mock/aes") { if (b && b.court3) AESST.court3 = b.court3; if (b && b.swCourt3) AESST.swCourt3 = b.swCourt3; if (b && b.serverChange) for (const w of AESST.watches.values()) w.changes = [{ at: Date.now(), text: b.serverChange }, ...(w.changes || [])]; /* test only: the scheduler found a change */ return send(res, 200, { watches: [...AESST.watches.values()] }); } // test only: AES moves a match
    if (p === "/functions/v1/ai") { if (!me) return send(res, 401, { message: "JWT required" }); return send(res, 200, { content: [{ type: "text", text: "Strengths:\n- Mock report from the server function (" + b.model + ")" }], stop_reason: "end_turn" }); }
    if (!me) return send(res, 401, { message: "JWT required" });
    if (p === "/rest/v1/rpc/college_request") { const u = [...users.values()].find((x) => x.id === me); if (!/\.edu$/i.test(u.email)) return send(res, 400, { message: "Use your school email (ending in .edu) so we can confirm you coach at a college." }); const cur = staff.get(me); if (cur?.status !== "approved") staff.set(me, { user_id: me, email: u.email, name: b.name, school: b.school, title: b.title, status: cur?.status === "denied" ? "denied" : "pending", at: now() }); return send(res, 200, staff.get(me).status); }
    if (p === "/rest/v1/rpc/college_status") { const s = staff.get(me); return send(res, 200, s ? { status: s.status, name: s.name, school: s.school } : { status: "none" }); }
    if (p === "/rest/v1/rpc/college_contact") { const s = staff.get(me); if (s?.status !== "approved") return send(res, 400, { message: "College staff only" }); if (!String(b.b || "").trim()) return send(res, 400, { message: "Write a message first" }); const r = recruits.get(String(b.c).toUpperCase()); if (!r || !r.listed) return send(res, 400, { message: "That player isn't listed anymore" }); if (interest.some((x) => x.from === me && x.code === r.code)) return send(res, 400, { message: "You wrote to this player's coaches this week. They have your message." }); interest.push({ id: uid(), team_id: r.team_id, code: r.code, player: `${r.data?.player?.first || ""} ${r.data?.player?.last || ""}`.trim(), from: me, name: s.name, school: s.school, title: s.title, email: s.email, body: String(b.b).trim().slice(0, 1500), at: now(), read: false }); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/college_inbox") { if (!canEdit(b.t, me)) return send(res, 200, null); return send(res, 200, interest.filter((x) => x.team_id === b.t).sort((a, c) => c.at.localeCompare(a.at)).map((x) => ({ id: x.id, player: x.player, code: x.code, name: x.name, school: x.school, title: x.title, email: x.email, body: x.body, at: x.at, new: !x.read }))); }
    if (p === "/rest/v1/rpc/college_inbox_read") { if (canEdit(b.t, me)) interest.forEach((x) => { if (x.team_id === b.t) x.read = true; }); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/recruit_search") {
      if (staff.get(me)?.status !== "approved") return send(res, 400, { message: "College staff only" });
      const f = b?.f || {}, out = [...recruits.values()].filter((r) => r.listed && r.data).filter((r) => { const d = r.data, s = d.season || {};
        if (f.grad?.length && !f.grad.includes(d.player.grad)) return false; if (f.pos?.length && !f.pos.some((x) => String(d.player.pos || "").toUpperCase().includes(x))) return false;
        if (f.q && !`${d.player.first} ${d.player.last} ${d.team?.name || ""} ${d.profile?.club || ""}`.toLowerCase().includes(String(f.q).toLowerCase())) return false;
        if (f.region && String(d.team?.region || "").toLowerCase() !== String(f.region).toLowerCase()) return false;
        for (const [k, v] of Object.entries(f.min || {})) if (typeof v === "number" && !(typeof s[k] === "number" && s[k] >= v)) return false; return true; })
        .map((r) => ({ code: r.code, updated: r.updated_at, player: r.data.player, team: r.data.team, ranks: r.data.ranks || [], clips: (r.data.clips || []).length, season: r.data.season }));
      return send(res, 200, out);
    }
    if (p === "/__mock/staff") return send(res, 200, [...staff.values()]);
    if (p === "/rest/v1/rpc/post_send") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Only the team's coaches can post announcements" }); if (!String(b.b || "").trim()) return send(res, 400, { message: "Write a message first" }); const u = [...users.values()].find((x) => x.id === me); const po = { id: uid(), team_id: b.t, body: String(b.b).trim(), by: u?.meta?.name || "Coach", pinned: !!b.pin, at: now(), reads: new Set() }; posts.push(po); return send(res, 200, { ...po, reads: 0, team_id: undefined }); }
    if (p === "/rest/v1/rpc/post_update") { const i = posts.findIndex((x) => x.id === b.pid); if (i < 0 || !canEdit(posts[i].team_id, me)) return send(res, 400, { message: "Only the team's coaches can change announcements" }); if (b.del) posts.splice(i, 1); else if (b.pin != null) posts[i].pinned = !!b.pin; return send(res, 200, null); }
    if (p === "/rest/v1/rpc/posts_for_team") { if (!isMember(b.t, me)) return send(res, 200, null); return send(res, 200, posts.filter((x) => x.team_id === b.t).sort((a, c) => +c.pinned - +a.pinned || c.at.localeCompare(a.at)).map((x) => ({ id: x.id, body: x.body, by: x.by, pinned: x.pinned, at: x.at, reads: x.reads.size }))); }
    if (p === "/rest/v1/rpc/rsvp_set") { if (!me) return send(res, 401, { message: "Sign in to answer" }); const ss = seasonShares.get(String(b.c).toUpperCase()); if (!ss) return send(res, 400, { message: "That team page isn't shared anymore" }); const k = ss.team_id + "|" + b.item + "|" + me; if (!b.s) rsvps.delete(k); else if (!["yes", "no", "maybe"].includes(b.s)) return send(res, 400, { message: "Choose going, can't go or maybe" }); else { const u = [...users.values()].find((x) => x.id === me); rsvps.set(k, { team_id: ss.team_id, item: b.item, user: me, name: u?.meta?.name || "A follower", status: b.s, player: b.p || null, at: now() }); } return send(res, 200, null); }
    if (p === "/rest/v1/rpc/rsvps_by_code") { if (!me) return send(res, 401, { message: "Sign in to answer" }); const ss = seasonShares.get(String(b.c).toUpperCase()); if (!ss) return send(res, 200, null); const out = {}; for (const r of rsvps.values()) if (r.team_id === ss.team_id) { const o = (out[r.item] = out[r.item] || { yes: 0, no: 0, maybe: 0, mine: null }); o[r.status]++; if (r.user === me) o.mine = r.status; } return send(res, 200, out); }
    if (p === "/rest/v1/rpc/rsvps_for_team") { if (!isMember(b.t, me)) return send(res, 200, null); return send(res, 200, [...rsvps.values()].filter((r) => r.team_id === b.t).map((r) => ({ item: r.item, name: r.name, status: r.status, player: r.player || null, at: r.at }))); }
    if (p === "/rest/v1/rpc/tryout_publish") { if (!me) return send(res, 401, { message: "Sign in to share a tryout" }); if (b.c) { const t = tryoutsCloud.get(String(b.c).toUpperCase()); if (!t || t.owner !== me) return send(res, 400, { message: "That tryout isn't yours to update" }); t.data = b.d; return send(res, 200, String(b.c).toUpperCase()); } const k = uid().replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase(); tryoutsCloud.set(k, { owner: me, data: b.d }); return send(res, 200, k); }
    if (p === "/rest/v1/rpc/tryout_open") { if (!me) return send(res, 401, { message: "Sign in to rate at this tryout" }); const k = String(b.c).toUpperCase(), t = tryoutsCloud.get(k); if (!t) return send(res, 200, null); return send(res, 200, { code: k, data: t.data, mine: tryoutRatings.get(k + "|" + me)?.ratings || null, owner: t.owner === me }); }
    if (p === "/rest/v1/rpc/tryout_rate") { if (!me) return send(res, 401, { message: "Sign in to rate at this tryout" }); const k = String(b.c).toUpperCase(); if (!tryoutsCloud.has(k)) return send(res, 400, { message: "That tryout isn't shared anymore" }); tryoutRatings.set(k + "|" + me, { code: k, user: me, name: String(b.nm || "Evaluator").slice(0, 40), ratings: b.r, at: now() }); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/tryout_all") { const k = String(b.c).toUpperCase(), t = tryoutsCloud.get(k); if (!t || t.owner !== me) return send(res, 200, null); return send(res, 200, [...tryoutRatings.values()].filter((x) => x.code === k).map((x) => ({ name: x.name, ratings: x.ratings, at: x.at }))); }
    if (p === "/rest/v1/rpc/tryout_unshare") { const k = String(b.c).toUpperCase(), t = tryoutsCloud.get(k); if (t && t.owner === me) { tryoutsCloud.delete(k); for (const x of [...tryoutRatings.keys()]) if (x.startsWith(k + "|")) tryoutRatings.delete(x); } return send(res, 200, null); }
    if (p === "/rest/v1/rpc/job_take") { if (!me) return send(res, 401, { message: "Sign in to volunteer" }); const ss = seasonShares.get(String(b.c).toUpperCase()); if (!ss) return send(res, 400, { message: "That team page isn't shared anymore" }); const k = [ss.team_id, b.item, b.job, me].join("|"); if (b.take === false) signups.delete(k); else { if ([...signups.values()].filter((x) => x.team_id === ss.team_id && x.item === b.item && x.job === b.job).length >= 10) return send(res, 400, { message: "That job is full" }); const u = [...users.values()].find((x) => x.id === me); if (!signups.has(k)) signups.set(k, { team_id: ss.team_id, item: b.item, job: b.job, user: me, name: u?.meta?.name || "A volunteer", at: now() }); } return send(res, 200, null); }
    if (p === "/rest/v1/rpc/jobs_by_code") { if (!me) return send(res, 401, { message: "Sign in to volunteer" }); const ss = seasonShares.get(String(b.c).toUpperCase()); if (!ss) return send(res, 200, null); const out = {}; for (const x of signups.values()) if (x.team_id === ss.team_id) { const o = (out[x.item + "/" + x.job] = out[x.item + "/" + x.job] || { n: 0, mine: false }); o.n++; if (x.user === me) o.mine = true; } return send(res, 200, out); }
    if (p === "/rest/v1/rpc/jobs_for_team") { if (!isMember(b.t, me)) return send(res, 200, null); return send(res, 200, [...signups.values()].filter((x) => x.team_id === b.t).map((x) => ({ item: x.item, job: x.job, name: x.name, at: x.at }))); }
    if (p === "/rest/v1/rpc/plays_publish") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Only the team's coaches can share plays" }); if (!Array.isArray(b.d)) return send(res, 400, { message: "Those plays can't be shared" }); if (b.d.length) teamPlays.set(b.t, b.d); else teamPlays.delete(b.t); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/boards_publish") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Only the team's coaches can share boards" }); if (!b.d || typeof b.d !== "object" || Array.isArray(b.d)) return send(res, 400, { message: "Those boards can't be shared" }); if (Object.keys(b.d).length) teamBoards.set(b.t, b.d); else teamBoards.delete(b.t); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/boards_by_code") { if (!me) return send(res, 401, { message: "Sign in to see the team's boards" }); const ss = seasonShares.get(String(b.c).toUpperCase()); if (!ss) return send(res, 200, null); return send(res, 200, teamBoards.get(ss.team_id) || {}); }
    if (p === "/rest/v1/rpc/request_send") { if (!me) return send(res, 401, { message: "Sign in to ask the coaches" }); const ss = seasonShares.get(String(b.c).toUpperCase()); if (!ss) return send(res, 400, { message: "That team page isn't shared anymore" });
      if (!["walk", "rep", "drill", "board", "form"].includes(b.kind)) return send(res, 400, { message: "That isn't something you can ask for" }); const ref = String(b.ref || "").slice(0, 80), at = teamRequests.findIndex((r) => r.team_id === ss.team_id && r.user_id === me && r.kind === b.kind && r.ref === ref);
      if (b.take === false) { if (at >= 0) teamRequests.splice(at, 1); return send(res, 200, null); } if (at < 0) teamRequests.push({ team_id: ss.team_id, user_id: me, name: (users.get(me)?.meta?.name) || "Someone on the team", kind: b.kind, ref, at: new Date().toISOString() }); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/requests_mine") { if (!me) return send(res, 401, { message: "Sign in to ask the coaches" }); const ss = seasonShares.get(String(b.c).toUpperCase()); return send(res, 200, ss ? teamRequests.filter((r) => r.team_id === ss.team_id && r.user_id === me).map((r) => r.kind + "/" + r.ref) : []); }
    if (p === "/rest/v1/rpc/requests_for_team") { if (!me || !canEdit(b.t, me)) return send(res, 200, null); const g = new Map(); for (const r of teamRequests.filter((x) => x.team_id === b.t)) { const k = r.kind + "/" + r.ref, e = g.get(k) || { kind: r.kind, ref: r.ref, n: 0, names: [], at: r.at }; e.n++; e.names.push(r.name); e.at = r.at; g.set(k, e); } return send(res, 200, [...g.values()].reverse()); }
    if (p === "/rest/v1/rpc/request_done") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Only the team's coaches can clear requests" }); for (let i = teamRequests.length - 1; i >= 0; i--) { const r = teamRequests[i]; if (r.team_id === b.t && r.kind === b.kind && r.ref === (b.ref || "")) teamRequests.splice(i, 1); } return send(res, 200, null); }
    if (p === "/rest/v1/rpc/plays_by_code") { if (!me) return send(res, 401, { message: "Sign in to see the team's plays" }); const ss = seasonShares.get(String(b.c).toUpperCase()); if (!ss) return send(res, 200, null); return send(res, 200, teamPlays.get(ss.team_id) || []); }
    if (p === "/rest/v1/rpc/posts_by_code") { if (!me) return send(res, 401, { message: "Sign in to read team announcements" }); const ss = seasonShares.get(String(b.c).toUpperCase()); if (!ss) return send(res, 200, null); const out = posts.filter((x) => x.team_id === ss.team_id).sort((a, c) => +c.pinned - +a.pinned || c.at.localeCompare(a.at)).map((x) => ({ id: x.id, body: x.body, by: x.by, pinned: x.pinned, at: x.at, new: !x.reads.has(me) })); posts.forEach((x) => { if (x.team_id === ss.team_id) x.reads.add(me); }); return send(res, 200, out); }
    if (p === "/rest/v1/rpc/film_share") { if (!canEdit(b.t, me)) return send(res, 400, { message: "Only the team's coaches can share film" }); let f = [...films.values()].find((x) => x.team_id === b.t && x.session_id === b.sid); if (!f) { f = { code: uid().slice(1, 9).toUpperCase().padEnd(8, "X"), team_id: b.t, session_id: b.sid }; films.set(f.code, f); } f.data = b.d; return send(res, 200, f.code); }
    if (p === "/rest/v1/rpc/film_open") { const f = films.get(String(b.c).toUpperCase()); if (!f) return send(res, 200, null); const k = f.code + ":" + me; const v = filmViews.get(k) || { code: f.code, user: me, watched: [] }; v.last = now(); filmViews.set(k, v); return send(res, 200, { ...f.data, watched: v.watched }); }
    if (p === "/rest/v1/rpc/film_watched") { const v = filmViews.get(String(b.c).toUpperCase() + ":" + me); if (v && !v.watched.includes(b.n)) v.watched.push(b.n); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/film_viewers") { const f = films.get(String(b.c).toUpperCase()); if (!f || !canEdit(f.team_id, me)) return send(res, 400, { message: "Only the team's coaches can see who watched" }); return send(res, 200, [...filmViews.values()].filter((v) => v.code === f.code).map((v) => { const u = users.get(v.user); return { name: u?.meta?.name || (u?.email || "").split("@")[0], watched: v.watched.length, last: v.last }; })); }
    if (p === "/rest/v1/rpc/film_unshare") { const f = films.get(String(b.c).toUpperCase()); if (!f || !canEdit(f.team_id, me)) return send(res, 400, { message: "Only the team's coaches can take film down" }); films.delete(f.code); return send(res, 200, null); }
    if (p === "/rest/v1/rpc/admin_email_list" && admins.has(me)) return send(res, 200, [...users.values()].filter((u) => u.meta?.email_ok === true).map((u) => ({ email: u.email, name: u.meta?.name || "", kind: u.meta?.kind || "", joined: now() })));
    if (p === "/rest/v1/rpc/admin_accounts" && admins.has(me)) { const byKind = {}; for (const u of users.values()) { const k = u.meta?.kind || "coach"; byKind[k] = (byKind[k] || 0) + 1; } return send(res, 200, { byKind, emailOk: [...users.values()].filter((u) => u.meta?.email_ok === true).length }); }
    if (p === "/rest/v1/rpc/is_admin") return send(res, 200, admins.has(me));
    if (p.startsWith("/rest/v1/rpc/admin_") && !admins.has(me)) return send(res, 400, { message: "Admins only" });
    if (p === "/rest/v1/rpc/admin_college_staff") return send(res, 200, [...staff.values()]);
    if (p === "/rest/v1/rpc/admin_coach_requests") return send(res, 200, [...coachVerify.values()]);
    if (p === "/rest/v1/rpc/admin_decide_coach") { const c = coachVerify.get(b.uid); if (c) c.status = b.approve ? "approved" : "denied"; return send(res, 200, null); }
    if (p === "/rest/v1/rpc/admin_decide_college") { const s = staff.get(b.uid); if (s) s.status = b.approve ? "approved" : "denied"; return send(res, 200, null); }
    if (p === "/rest/v1/rpc/admin_growth") {
      // weeks (Monday starts) with teams that tracked a match with plays; the rest from what the mock keeps
      const mon = (d) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
      const today = new Date().toISOString().slice(0, 10), n = Math.max(4, Math.min(52, b.weeks || 12)), weeks = [];
      const R = [...records.values()].filter((r) => !r.deleted), tracked = R.filter((r) => r.store === "matches" && /^\d{4}-\d{2}-\d{2}$/.test(r.data.date || "") && r.data.date <= today && R.some((l) => l.store === "logs" && l.data.matchId === r.id && (l.data.events || []).length));
      const act = new Set(tracked.map((r) => r.team_id + "|" + mon(r.data.date)));
      for (let i = n - 1; i >= 0; i--) { const d = new Date(mon(today) + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - i * 7); const wk = d.toISOString().slice(0, 10); d.setUTCDate(d.getUTCDate() - 7); const pw = d.toISOString().slice(0, 10);
        const here = [...act].filter((x) => x.endsWith("|" + wk)).map((x) => x.split("|")[0]), prev = [...act].filter((x) => x.endsWith("|" + pw)).map((x) => x.split("|")[0]);
        weeks.push({ week: wk, active: here.length, prev: prev.length, kept: here.filter((t) => prev.includes(t)).length, matches: tracked.filter((r) => mon(r.data.date) === wk).length, newTeams: 0, newUsers: 0, followers: 0, posts: 0, helperLinks: 0 }); }
      return send(res, 200, { weeks, followersTotal: 0, teamsTotal: teams.size, at: new Date().toISOString() });
    }
    if (p === "/rest/v1/rpc/admin_overview") {
      const R = [...records.values()].filter((r) => !r.deleted), ms = R.filter((r) => r.store === "matches" && r.data.kind === "match");
      return send(res, 200, { users: users.size, users7: users.size, teams: teams.size, activeTeams7: new Set(R.map((r) => r.team_id)).size, matches: ms.length, matches7: ms.length, liveNow: ms.filter((r) => r.data.status === "live").length,
        teamPages: seasonShares.size, gamecasts: shares.size, recruitProfiles: recruits.size, notifyPhones: pushSubs.size,
        errors: Object.values(appErrors.reduce((g, e) => { const x = g[e.message] || (g[e.message] = { message: e.message, count: 0, users: 0, last: e.at, version: e.version, page: e.page, stack: e.stack }); x.count++; x.last = e.at; return g; }, {})),
        recentUsers: [...users.values()].reverse().slice(0, 12).map((u) => ({ email: u.email, at: new Date().toISOString() })),
        teamsList: [...teams.values()].map((t) => ({ id: t.id, name: t.name, members: members.filter((m) => m.team_id === t.id).length, matches: ms.filter((r) => r.team_id === t.id).length, last: new Date().toISOString(), created: new Date().toISOString() })), at: new Date().toISOString() });
    }
    if (p === "/rest/v1/rpc/admin_pictures") return send(res, 200, [...files.keys()].reverse().map((k) => { const path = k.replace(/^media\//, ""), t = teams.get(path.split("/")[0]); return { path, at: new Date().toISOString(), team: t ? t.name : null }; }));
    if (p === "/rest/v1/rpc/admin_remove_picture") {
      files.delete("media/" + b.path);
      for (const r of records.values()) for (const k of ["photo", "logo", "oppLogo"]) if (typeof r.data?.[k] === "string" && r.data[k].includes("/media/" + b.path)) { delete r.data[k]; r.u = Date.now(); r.updated_at = now(); }
      return send(res, 200, null);
    }
    if (p.startsWith("/storage/v1/object/") && req.method === "POST") { const path = p.slice("/storage/v1/object/".length), team = path.split("/")[1]; if (!canEdit(team, me)) return send(res, 403, { message: "new row violates row-level security policy" }); files.set(path, { type: req.headers["content-type"], data: raw }); return send(res, 200, { Key: path }); }
    const P = q(url);
    if (p === "/rest/v1/teams_cloud" && req.method === "POST") { if (!coachOk(me)) return send(res, 403, { message: "new row violates row-level security policy for table \"teams_cloud\"" }); if (teams.has(b.id)) return send(res, 409, { message: "duplicate key" }); teams.set(b.id, { ...b, owner: me }); members.push({ team_id: b.id, user_id: me, role: "owner", email: users.get(me).email, joined_at: now() }); return send(res, 201); }
    // player fees: the owner and coaches only (as row-level security does)
    if (p === "/rest/v1/team_fees" && req.method === "POST") { for (const r of b) { if (!canEdit(r.team_id, me)) return send(res, 403, { message: "new row violates row-level security policy" }); fees.set(r.team_id, { team_id: r.team_id, data: r.data, u: r.u }); } return send(res, 201, null); }
    if (p === "/rest/v1/team_fees" && req.method === "GET") { const t = val(P.team_id); return send(res, 200, canEdit(t, me) && fees.has(t) ? [fees.get(t)] : []); }
    if (p === "/rest/v1/records" && req.method === "POST") {
      for (const r of b) { if (!canEdit(r.team_id, me)) return send(res, 403, { message: "new row violates row-level security policy" }); const k = r.store + "|" + r.id, old = records.get(k); if (old && r.u < old.u) continue; records.set(k, { ...r, updated_at: now() }); }
      return send(res, 201);
    }
    if (p === "/rest/v1/records" && req.method === "GET") {
      const t = val(P.team_id), since = val(P.updated_at), inclusive = P.updated_at.startsWith("gte."); if (!isMember(t, me)) return send(res, 200, []);
      const rows = [...records.values()].filter((r) => r.team_id === t && (canEdit(t, me) || !COACH_STORES.includes(r.store)) && (inclusive ? r.updated_at >= since : r.updated_at > since)).sort((a, b) => (a.updated_at < b.updated_at ? -1 : 1)).slice(0, +P.limit || 500);
      return send(res, 200, rows);
    }
    if (p === "/rest/v1/invites" && req.method === "POST") { if (!canEdit(b.team_id, me)) return send(res, 403, { message: "rls" }); invites.set(b.code, b); return send(res, 201); }
    if (p === "/rest/v1/members" && req.method === "GET" && P.user_id) { return send(res, 200, members.filter((m) => m.user_id === val(P.user_id) && m.user_id === me)); }
    if (p === "/rest/v1/members" && req.method === "GET") { const t = val(P.team_id); return send(res, 200, members.filter((m) => m.team_id === t && (canEdit(t, me) || m.user_id === me))); }
    if (p === "/rest/v1/recruit_boards" && req.method === "GET") { const t = val(P.team_id); return send(res, 200, [...boards.values()].filter((x) => x.team_id === t && isMember(t, me))); }
    if (p === "/rest/v1/recruit_boards" && req.method === "POST") { if (!canEdit(b.team_id, me)) return send(res, 403, { message: "rls" }); boards.set(b.code, b); return send(res, 201); }
    if (p === "/rest/v1/recruit_shares" && req.method === "GET") { const t = val(P.team_id), pl = val(P.player_id); return send(res, 200, [...recruits.values()].filter((r) => r.team_id === t && r.player_id === pl && isMember(t, me))); }
    if (p === "/rest/v1/recruit_shares" && req.method === "POST") { if (!canEdit(b.team_id, me)) return send(res, 403, { message: "rls" }); recruits.set(b.code, { ...b, updated_at: now() }); return send(res, 201); }
    if (p === "/rest/v1/recruit_shares" && req.method === "DELETE") { const t = val(P.team_id), pl = val(P.player_id); if (!canEdit(t, me)) return send(res, 403, { message: "rls" }); for (const [k, r] of recruits) if (r.team_id === t && r.player_id === pl) recruits.delete(k); return send(res, 204); }
    if (p === "/rest/v1/recruit_shares" && req.method === "PATCH" && P.team_id) { const t = val(P.team_id), pl = val(P.player_id); if (!canEdit(t, me)) return send(res, 403, { message: "rls" }); for (const r of recruits.values()) if (r.team_id === t && r.player_id === pl) Object.assign(r, b); return send(res, 204); }
    if (p === "/rest/v1/recruit_shares" && req.method === "PATCH") { const r = recruits.get(val(P.code)); if (!r || !canEdit(r.team_id, me)) return send(res, 403, { message: "rls" }); Object.assign(r, b); return send(res, 204); }
    if (p === "/rest/v1/season_shares" && req.method === "GET") { const t = val(P.team_id), se = val(P.season_id); return send(res, 200, [...seasonShares.values()].filter((s) => s.team_id === t && s.season_id === se && isMember(t, me))); }
    if (p === "/rest/v1/season_shares" && req.method === "POST") { if (!canEdit(b.team_id, me)) return send(res, 403, { message: "rls" }); seasonShares.set(b.code, b); return send(res, 201); }
    if (p === "/rest/v1/live_shares" && req.method === "GET") { const t = val(P.team_id), m = val(P.match_id); return send(res, 200, [...shares.values()].filter((s) => s.team_id === t && s.match_id === m && isMember(t, me))); }
    if (p === "/rest/v1/live_shares" && req.method === "POST") { if (!canEdit(b.team_id, me)) return send(res, 403, { message: "rls" }); shares.set(b.code, b); return send(res, 201); }
    send(res, 404, { message: "not mocked: " + req.method + " " + p });
  });
}); srv.listen(port, () => ok(srv)); });
if (require.main === module) module.exports(+(process.argv[2] || 54321)).then(() => console.log("mock supabase running"));
