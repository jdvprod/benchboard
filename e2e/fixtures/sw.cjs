// A pretend SportWrench / OTTO EVENT event: the same paths and JSON shapes eventslegacy.ottoevent.ai serves
// (read from a real SoCal Cup event's pages, December 2026), with made-up teams.
const KEY = "5c3f1d2ab", DIV = 31500, P = "08929617-4635-4e6e-9d9b-0df23da0e2c9", B = "3ce0df7b-4b24-4887-affc-f35b95351469";
const US = [501, "Clovis North 16"], M = [502, "Mavericks 16-1"], C = [503, "Coast 16 Navy"], L = [504, "Legacy 16 Red"], R = [505, "Rivals 16"];
const at = (day, h, m = 0) => { const [y, mo, d] = day.split("-").map(Number); return Date.UTC(y, mo - 1, d, h, m); };
const sets = (...xs) => { const o = {}; xs.forEach(([a, b], i) => { o["set" + (i + 1)] = `${a}-${b}`; }); return o; };
const pm = (id, ms, court, a, b, ref, res) => ({ match_id: id, team1_roster_id: a[0], team1_name: a[1], team1_code: "c" + a[0], team2_roster_id: b[0], team2_name: b[1], team2_code: "c" + b[0], ref_roster_id: ref ? ref[0] : null, ref_team_name: ref ? ref[1] : null, ref_team_code: null, display_name: "R1P3M" + id.slice(-1), division_short_name: "16/15", date_start: ms, court_name: court, results: res || null });
function routes({ court3 = "AIM Sportsplex HQ Ct 5", day1 = "2027-03-13", day2 = "2027-03-14" } = {}) {
  const [y1, m1, d1] = day1.split("-"), [y2, m2, d2] = day2.split("-");
  const won = { ...sets([25, 20], [25, 18]), winner: "1", team1: { matches_won: 1, roster_team_id: 501 }, team2: { matches_won: 0, roster_team_id: 504 } };
  const pool = {
    event_id: KEY, uuid: P, display_name: "R1P3", display_name_short: "Pool 3", is_pool: 1,
    results: [pm("m-0001", at(day1, 8), "AIM Sportsplex HQ Ct 5", US, L, M, won)],
    upcoming_matches: [pm("m-0002", at(day1, 9), "AIM Sportsplex HQ Ct 5", C, L, US), pm("m-0003", at(day1, 10), court3, US, M, C), pm("m-0004", at(day1, 11), "AIM Sportsplex HQ Ct 5", M, C, L)],
  };
  return {
    [`/api/esw/${KEY}`]: { event_id: KEY, long_name: "SoCal Cup: 16/15 Tourney 3", city: "Seal Beach", state: "CA", date_start: `${m1}/${d1}/${y1}`, date_end: `${m2}/${d2}/${y2}`, days: [day1, day2], timezone: "America/Los_Angeles", locations: [{ location_name: "AIM Sportsplex", city: "Seal Beach", state: "CA" }] },
    [`/api/esw/${KEY}/divisions`]: [{ event_id: KEY, name: "16/15", short_name: "16/15", division_id: DIV, teams_count: 5 }],
    [`/api/esw/${KEY}/divisions/${DIV}/teams`]: [US, M, C, L, R].map(([id, n]) => ({ roster_team_id: id, organization_code: "c" + id, team_name: n, short_name: "16/15", state: "CA", club_name: n.split(" ")[0] + " Volleyball" })),
    [`/api/esw/${KEY}/teams/501`]: {
      roster_team_id: 501, team_name: US[1], club_name: "Clovis Volleyball",
      upcoming: [
        { match_type: "ref", match_id: "m-0002", results: null, display_name: "R1P3M2", date_start: at(day1, 9), court_name: "AIM Sportsplex HQ Ct 5", pool_bracket_id: P, is_pool: 1, opponent_team_name: C[1], pb_name: "Pool 3", round_name: "Round 1" },
        { match_type: "team1", match_id: "m-0003", results: null, display_name: "R1P3M3", date_start: at(day1, 10), court_name: court3, pool_bracket_id: P, is_pool: 1, opponent_team_name: M[1], pb_name: "Pool 3", round_name: "Round 1" },
        { match_type: "team2", match_id: "b-0018", results: null, display_name: "R2G1M1", date_start: at(day2, 11), court_name: "AIM Sportsplex HQ Ct 4", pool_bracket_id: B, is_pool: 0, opponent_team_name: R[1], pb_name: "Gold 1", round_name: "Round 2" },
      ],
      results: [{ uuid: P, is_pool: 1, pb_name: "Pool 3", round_name: "Round 1", matches: JSON.stringify([{ match_type: "team1", match_id: "m-0001", unix_finished: 1, display_name: "R1P3M1", date_start: at(day1, 8), opponent_team_name: L[1], opponent_team_id: 504, results: won }]) }],
      athletes: [], staff: [],
    },
    [`/api/esw/${KEY}/pools/${P}`]: pool,
    [`/api/esw/${KEY}/brackets/${B}/matches`]: { display_name: "R2G1", matches: [
      { match_id: "b-0018", match_number: 1, team1_roster_id: 505, team1_name: R[1], team2_roster_id: 501, team2_name: US[1], ref_roster_id: 506, ref_name: "Wave 16", display_name: "R2G1M1", date_start: String(at(day2, 11)), court_name: "AIM Sportsplex HQ Ct 4", results: null,
        finishes: JSON.stringify({ Winner: { next_ref: {}, next_match: { court: "AIM Sportsplex HQ Ct 4", match_id: "b-0020", week_day: "Sun", display_name: "R2G1M3", start_time_string: "1:00 PM" } }, Loser: { next_ref: { court: "AIM Sportsplex HQ Ct 4", match_id: "b-0020", display_name: "R2G1M3", start_time_string: "1:00 PM" }, next_match: {} } }) },
      { match_id: "b-0019", match_number: 2, team1_roster_id: 507, team1_name: "A5 16", team2_roster_id: 508, team2_name: "Tstreet 16", ref_roster_id: 509, ref_name: "Bay 16", display_name: "R2G1M2", date_start: String(at(day2, 11)), court_name: "AIM Sportsplex HQ Ct 5", results: null },
    ] },
  };
}
const fakeFetch = (table) => async (u) => { const p = u.replace(/^https:\/\/[^/]+/, ""); return p in table ? new Response(JSON.stringify(table[p]), { status: 200 }) : new Response("nope", { status: 404 }); };
module.exports = { KEY, DIV, routes, fakeFetch };
