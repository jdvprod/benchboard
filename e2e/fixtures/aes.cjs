// A pretend AES event (results.advancedeventsystems.com): the same paths and JSON shapes the AES site loads.
// Used by the unit tests and by the end-to-end mock server. Pass a different court for match 3 to "move" it.
const KEY = "PTAwMDAwMzg4Mzk90";
const pm = (id, t, court, a, b, w, sets = [], won) => ({
  MatchId: id, MatchFullName: "Match " + id, ScheduledStartDateTime: t, Court: { Name: court },
  FirstTeamId: a[0], FirstTeamName: a[1], SecondTeamId: b[0], SecondTeamName: b[1], WorkTeamId: w ? w[0] : null, WorkTeamText: w ? w[1] : null,
  Sets: sets.map(([x, y]) => ({ FirstTeamScore: x, SecondTeamScore: y, ScoreText: `${x}-${y}` })), FirstTeamWon: won === 1, SecondTeamWon: won === 2,
});
const US = [501, "Clovis North 16 (3)"], M = [502, "Mavericks 16-1"], C = [503, "Coast 16 Navy"], L = [504, "Legacy 16 Red"];
function routes({ court3 = "Court 12", day1 = "2027-03-13", day2 = "2027-03-14", us = US } = {}) {
  const pool = { PlayId: 9001, FullName: "Pool 3", Teams: [us, M, C, L].map(([id, n]) => ({ TeamId: id, TeamName: n, TeamCode: "c" + id, Club: { Name: "Club " + id } })) };
  return {
    [`/api/event/${KEY}`]: { Key: KEY, Name: "Far Western Qualifier", Location: "Reno-Sparks Convention Center (Reno, NV)", StartDate: day1 + "T00:00:00", EndDate: day2 + "T00:00:00", Divisions: [{ DivisionId: 193839, Name: "16 Open", CodeAlias: "16O" }] },
    [`/api/event/${KEY}/division/193839/playdays`]: [{ DateTime: day1 + "T00:00:00", HasPools: true }, { DateTime: day2 + "T00:00:00", HasPools: false }],
    [`/api/event/${KEY}/division/193839/plays/${day1}`]: [pool],
    [`/api/event/${KEY}/poolsheet/9001`]: { Matches: [
      pm(1, day1 + "T08:00:00", "Court 12", us, M, C, [[25, 20], [25, 18]], 1),
      pm(2, day1 + "T09:00:00", "Court 12", C, L, us),
      pm(3, day1 + "T10:00:00", court3, L, us, M),
      pm(4, day1 + "T11:00:00", "Court 12", M, C, L, [[25, 23], [22, 25], [15, 9]], 1),
    ] },
    [`/api/event/${KEY}/division/193839/plays/${day2}`]: [{ PlayId: 9100, FullName: "Gold Bracket", Roots: [{ Match: { ...pm(20, day2 + "T13:00:00", "Court 4", [0, ""], [0, ""]), FirstTeamId: null, SecondTeamId: null, FirstTeamText: "Winner of Match 18", SecondTeamText: "Winner of Match 19" },
      TopSource: { Match: pm(18, day2 + "T11:00:00", "Court 4", us, [505, "Rivals 16"], [506, "Wave 16"]) }, BottomSource: { Match: pm(19, day2 + "T11:00:00", "Court 5", [507, "A5 16"], [508, "Tstreet 16"], us) } }] }],
    [`/odata/${KEY}/standings(dId=193839,cId=null,tIds=[])?$orderby=TeamName`]: { value: [{ TeamId: 501, TeamName: "Clovis North 16", TeamCode: "FCN16" }, { TeamId: 502, TeamName: "Mavericks 16-1" }, { TeamId: 503, TeamName: "Coast 16 Navy" }, { TeamId: 504, TeamName: "Legacy 16 Red" }] },
  };
}
/** A fetch that answers from the table (404 for anything else). */
const fakeFetch = (table) => async (u) => { const p = u.replace("https://results.advancedeventsystems.com", ""); return p in table ? new Response(JSON.stringify(table[p]), { status: 200 }) : new Response("nope", { status: 404 }); };
module.exports = { KEY, pm, routes, fakeFetch, US, M, C, L };
