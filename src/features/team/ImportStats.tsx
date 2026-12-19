/** Team tab: bring in stats from Hudl, SoloStats, MaxPreps or a spreadsheet. */
import { useState } from "react";
import { importMatch, matchesOf, save, team, teamPlayers, toast, todayISO, uid } from "../../data/store";
import { Player } from "../../data/model";
import { Card, Seg } from "../../ui/kit";
import { readXlsx } from "../../lib/xlsx";
import { localISO } from "../../lib/dates";
import { Field, FIELD_LABEL, FIELDS, formatFrom, guessFields, Line, linesOf, matchEvents, oppFromFileName, plansFrom, readText, Table, toTable } from "../../import/statsImport";
import { positionCell } from "./parseRoster";
import { Dvw, parseDvw, toFloorCall } from "../../import/dvw";
import { TypeBoxScore } from "./TypeBoxScore";

/** A DataVolley file waiting to come in: which of its two teams is ours. */
interface PendingDv { id: string; name: string; d: Dvw; us: "home" | "vis" }
const looksLike = (a: string, b: string) => { const n = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, ""); return !!n(a) && !!n(b) && (n(a).includes(n(b)) || n(b).includes(n(a))); };

type Mode = "match" | "season" | "rows";
interface Pending { id: string; name: string; table: Table; fields: Field[]; mode: Mode; opp: string; date: string; scores: string; sheet?: string }
const KIND: Record<Table["kind"], string> = { maxpreps: "MaxPreps file (from Hudl, SoloStats and others)", csv: "Spreadsheet (CSV)", tsv: "Spreadsheet (tab-separated)", xlsx: "Excel spreadsheet" };
const statCount = (f: Field[]) => f.filter((x) => /^[A-Z]/.test(x)).length;
const sameNum = (a: string, b: string) => !!a && !!b && (a === b || (/^\d+$/.test(a) && /^\d+$/.test(b) && +a === +b && a.replace(/^0+/, "") === b.replace(/^0+/, "")));

export function ImportStats() {
  const t = team()!, [files, setFiles] = useState<Pending[]>([]), [addNew, setAddNew] = useState(true), [busy, setBusy] = useState(false);
  const roster = teamPlayers(), [dvs, setDvs] = useState<PendingDv[]>([]), [typing, setTyping] = useState(false);
  const find = (l: Line): Player | undefined => roster.find((p) => sameNum(p.num, l.num)) || (l.first || l.last ? roster.find((p) => p.first.toLowerCase() === l.first.toLowerCase() && (!l.last || p.last.toLowerCase().startsWith(l.last.toLowerCase().slice(0, 3)))) : undefined);

  const read = async (list: FileList | null) => {
    if (!list?.length) return; setBusy(true);
    const out: Pending[] = [];
    for (const f of Array.from(list)) {
      if (/\.(dvw|vsm)$/i.test(f.name)) {
        try {
          // DataVolley often saves in Windows-1252 (accented names): read as UTF-8 when it is, else as that
          const buf = await f.arrayBuffer(); let text: string;
          try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { text = new TextDecoder("windows-1252").decode(buf); }
          const d = parseDvw(text);
          setDvs((x) => x.concat({ id: uid("dv"), name: f.name, d, us: looksLike(d.teams.vis, t.name) && !looksLike(d.teams.home, t.name) ? "vis" : "home" }));
        } catch (e: any) { toast(`${f.name}: ${e?.message || "couldn't read this DataVolley file."}`); }
        continue;
      }
      try {
        let table: Table, sheet: string | undefined;
        if (/\.xlsx$/i.test(f.name)) {
          // the sheet that looks most like player stats
          const sheets = await readXlsx(await f.arrayBuffer());
          const best = sheets.map((s) => ({ s, t: toTable(s.rows, "xlsx") })).sort((a, b) => statCount(guessFields(b.t.header)) - statCount(guessFields(a.t.header)))[0];
          if (!best) throw new Error("empty"); table = best.t; sheet = sheets.length > 1 ? best.s.name : undefined;
        } else table = readText(await f.text());
        if (!table.header.length || !table.rows.length) { toast(`${f.name}: couldn't find a table of player stats in it.`); continue; }
        const fields = guessFields(table.header), byRows = fields.includes("date") && fields.includes("opp");
        out.push({ id: uid("f"), name: f.name, table, fields, sheet, mode: byRows ? "rows" : /season|total/i.test(f.name) ? "season" : "match", opp: oppFromFileName(f.name), date: f.lastModified ? localISO(new Date(f.lastModified)) : todayISO(), scores: "" });
      } catch { toast(`${f.name}: couldn't read this file. Save it as .csv, .xlsx or the MaxPreps .txt export.`); }
    }
    setFiles((x) => x.concat(out)); setBusy(false);
  };
  const upd = (id: string, p: Partial<Pending>) => setFiles((x) => x.map((f) => (f.id === id ? { ...f, ...p } : f)));

  const preview = files.map((f) => {
    const lines = linesOf(f.table, f.fields), plans = plansFrom(lines, f), notes = new Set<string>();
    plans.forEach((pl) => matchEvents(pl, () => "x", notes as any));
    const matched = lines.filter((l) => find(l)), fresh = lines.filter((l) => !find(l));
    const dupes = plans.filter((pl) => matchesOf().some((m) => m.imported && m.date === pl.date && m.opp.toLowerCase() === pl.opp.toLowerCase()));
    return { f, lines, plans, notes, matched, fresh, dupes };
  });
  const total = preview.reduce((n, p) => n + p.plans.length - p.dupes.length, 0);

  const run = () => {
    let made = 0, added = 0;
    const created = new Map<string, string>(); // new players by number/name key, so several files share them
    for (const { f, plans, dupes } of preview) {
      for (const pl of plans) {
        if (dupes.includes(pl)) continue;
        const pid = (l: Line): string | null => {
          const p = find(l); if (p) return p.id;
          const key = l.num || (l.first + " " + l.last).toLowerCase();
          if (created.has(key)) return created.get(key)!;
          if (!addNew) return null;
          const np: Player = { id: uid("p"), teamId: t.id, num: l.num, first: l.first, last: l.last, pos: positionCell(l.pos) || "OH", grad: null, height: "", active: true, goals: [], notes: "" };
          save("players", np); roster.push(np); created.set(key, np.id); added++; return np.id;
        };
        const { bestOf, setTo } = formatFrom(pl.scores);
        importMatch({ opp: pl.opp, date: pl.date, bestOf, setTo, imported: { source: KIND[f.table.kind], file: f.name, at: Date.now(), season: pl.season || undefined }, events: matchEvents(pl, pid, new Set()) as any });
        made++;
      }
    }
    setFiles([]);
    toast(`Imported ${made} ${made === 1 ? "match" : "matches"}${added ? ` and added ${added} ${added === 1 ? "player" : "players"}` : ""}. Find them in Stats and on the Team tab.`);
  };

  const runDv = () => {
    let made = 0, added = 0;
    for (const x of dvs) {
      const players = x.d.players[x.us];
      const pid = (num: string): string | null => {
        const p = roster.find((r) => sameNum(r.num, num)); if (p) return p.id;
        if (!addNew) return null;
        const dp = players.find((y) => y.num === num);
        const np: Player = { id: uid("p"), teamId: t.id, num, first: dp?.first || "", last: dp?.last || "", pos: "OH", grad: null, height: "", active: true, goals: [], notes: "" };
        save("players", np); roster.push(np); added++; return np.id;
      };
      const c = toFloorCall(x.d, x.us, pid);
      importMatch({ opp: c.opp, date: c.date || todayISO(), bestOf: c.bestOf, imported: { source: "DataVolley", file: x.name, at: Date.now() }, events: c.events as any });
      made++;
    }
    setDvs([]);
    toast(`Imported ${made} DataVolley ${made === 1 ? "match" : "matches"}, rally by rally${added ? `, and added ${added} ${added === 1 ? "player" : "players"}` : ""}. Add the match video in Film Room and every play lines up with it.`);
  };

  return <Card title="Import stats from another app">
    <p className="small" style={{ marginTop: 0 }}>Bring last season (or this one) over from <b>Hudl</b> or <b>SoloStats</b> (export each match's MaxPreps file, a .txt), from <b>MaxPreps</b>, or from any spreadsheet (.xlsx or .csv, one row per player). <b>DataVolley</b> scouting files (.dvw, also from VolleyStation and Click&amp;Scout) come in rally by rally. GameChanger doesn't export volleyball stats yet.</p>
    <div className="row"><label className="btn sm primary" style={{ cursor: "pointer" }}>{busy ? "Reading…" : files.length ? "Add more files" : "Choose files"}<input type="file" multiple accept=".txt,.csv,.tsv,.xlsx,.dvw,text/plain,text/csv" hidden onChange={(e) => { read(e.target.files); e.target.value = ""; }} /></label>
      <button className="btn sm" aria-expanded={typing} onClick={() => setTyping(!typing)}>Type in a box score</button></div>
    {typing && <TypeBoxScore onDone={() => setTyping(false)} />}
    {dvs.map((x) => { const c = toFloorCall(x.d, x.us, (n) => roster.find((r) => sameNum(r.num, n))?.id || null), ours = x.us === "home" ? x.d.teams.home : x.d.teams.vis;
      return <div key={x.id} className="imp-file">
        <div className="row between"><div><b>{x.name}</b><div className="small muted">DataVolley scouting file · {x.d.teams.home} vs {x.d.teams.vis}{x.d.date ? ` · ${x.d.date}` : ""} · {c.rallies} rallies, {c.plays} plays{c.hasVideo ? " · with video times" : ""}</div></div>
          <button className="btn sm ghost" onClick={() => setDvs((y) => y.filter((z) => z.id !== x.id))} aria-label={"Remove " + x.name}>Remove</button></div>
        <div className="row" style={{ marginTop: 8 }}><span className="small">Your team is</span>
          <Seg value={x.us} onChange={(v) => setDvs((y) => y.map((z) => (z.id === x.id ? { ...z, us: v } : z)))} label="Which team is yours" options={[["home", x.d.teams.home], ["vis", x.d.teams.vis]]} /></div>
        <p className="small" style={{ margin: "8px 0 0" }}>{ours}: {x.d.players[x.us].length - c.unknown.length} of {x.d.players[x.us].length} players on your roster{c.unknown.length ? ` · not yet: #${c.unknown.slice(0, 6).join(", #")}` : ""}. {c.opp}'s kills, aces and errors count against them by jersey number.</p>
        {x.d.warnings.length > 0 && <p className="small muted" style={{ margin: "4px 0 0" }}>{x.d.warnings.length} code{x.d.warnings.length === 1 ? "" : "s"} FloorCall doesn't use were left out.</p>}
      </div>; })}
    {dvs.length > 0 && <div className="stack" style={{ marginTop: 10 }}>
      {dvs.some((x) => toFloorCall(x.d, x.us, (n) => roster.find((r) => sameNum(r.num, n))?.id || null).unknown.length) && <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={addNew} onChange={(e) => setAddNew(e.target.checked)} /> Add players who aren't on the roster yet</label>}
      <div className="row"><button className="btn primary" onClick={runDv}>Import {dvs.length} DataVolley {dvs.length === 1 ? "match" : "matches"}</button><button className="btn" onClick={() => setDvs([])}>Cancel</button></div>
      <p className="keys">DataVolley matches come in rally by rally, so side-out, rotation, pass and situation numbers all work, as do the court charts and match prediction.</p>
    </div>}
    {preview.map(({ f, lines, plans, notes, matched, fresh, dupes }) => <div key={f.id} className="imp-file">
      <div className="row between"><div><b>{f.name}</b><div className="small muted">{KIND[f.table.kind]}{f.sheet ? ` · sheet "${f.sheet}"` : ""} · {lines.length} {lines.length === 1 ? "player" : "players"}{f.table.skipped ? ` · ${f.table.skipped} total lines left out` : ""}</div></div>
        <button className="btn sm ghost" onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} aria-label={"Remove " + f.name}>Remove</button></div>
      <div className="row" style={{ marginTop: 8 }}><span className="small">This file is</span>
        <Seg value={f.mode} onChange={(v) => upd(f.id, { mode: v })} label="What the file holds" options={[["match", "One match"], ["season", "Season totals"], ...(f.fields.includes("date") && f.fields.includes("opp") ? [["rows", "Several matches"] as [Mode, string]] : [])]} /></div>
      {f.mode === "match" && <div className="imp-grid">
        <label className="field"><span className="label">Opponent</span><input value={f.opp} onChange={(e) => upd(f.id, { opp: e.target.value })} placeholder="e.g. Buchanan" /></label>
        <label className="field"><span className="label">Date</span><input type="date" value={f.date} onChange={(e) => upd(f.id, { date: e.target.value })} /></label>
        <label className="field"><span className="label">Set scores (optional)</span><input value={f.scores} onChange={(e) => upd(f.id, { scores: e.target.value })} placeholder="25-20, 22-25, 15-12" /></label>
      </div>}
      {f.mode === "season" && <p className="small muted">Season totals count toward season stats and player pages, but don't show as a match result.</p>}
      {f.mode === "rows" && <p className="small muted">{plans.length} {plans.length === 1 ? "match" : "matches"} by date and opponent{plans.some((p) => !p.scores.length) ? "; matches without set scores in the file come in without a result" : ""}.</p>}
      <details className="imp-cols"><summary>Columns: {statCount(f.fields)} stats matched{f.fields.some((x) => x === "ignore") ? `, ${f.fields.filter((x) => x === "ignore").length} left out` : ""}. Check them</summary>
        <div className="imp-colgrid">{f.table.header.map((h, i) => <div key={i} className="field"><span className="label" aria-hidden="true">{h || `Column ${i + 1}`}</span>
          <select className="input" aria-label={`Column "${h || i + 1}" imports as`} value={f.fields[i]} onChange={(e) => upd(f.id, { fields: f.fields.map((x, j) => (j === i ? (e.target.value as Field) : x)) })}>{FIELDS.map((k) => <option key={k} value={k}>{FIELD_LABEL[k]}</option>)}</select></div>)}</div>
      </details>
      <p className="small" style={{ margin: "8px 0 0" }}>{matched.length} on your roster{fresh.length ? ` · ${fresh.length} not yet: ${fresh.slice(0, 4).map((l) => `${l.num ? "#" + l.num + " " : ""}${l.first} ${l.last}`.trim()).join(", ")}${fresh.length > 4 ? "…" : ""}` : ""}</p>
      {notes.has("passes-unrated") && <p className="small muted" style={{ margin: "4px 0 0" }}>Receptions in this file have no pass ratings, so they're left out: a pass average can't be made up.</p>}
      {notes.has("passes-4scale") && <p className="small muted" style={{ margin: "4px 0 0" }}>Pass averages look like a 0–4 scale; they're converted to 0–3.</p>}
      {dupes.length > 0 && <p className="small" style={{ margin: "4px 0 0", color: "var(--warn)" }}>{dupes.map((d) => `${d.opp} on ${d.date}`).join(", ")} {dupes.length === 1 ? "was" : "were"} already imported and will be skipped.</p>}
    </div>)}
    {files.length > 0 && <div className="stack" style={{ marginTop: 10 }}>
      {preview.some((p) => p.fresh.length) && <label className="small row" style={{ gap: 6 }}><input type="checkbox" checked={addNew} onChange={(e) => setAddNew(e.target.checked)} /> Add players who aren't on the roster yet</label>}
      <div className="row"><button className="btn primary" disabled={!total} onClick={run}>Import {total} {total === 1 ? "match" : "matches"}</button><button className="btn" onClick={() => setFiles([])}>Cancel</button></div>
      <p className="keys">Imported matches count for players' stats, reports, FloorCall Live and Recruit. They don't have rally-by-rally detail, so side-out, rotation and situation numbers only come from matches you track. Delete one from Matches & practices if it went wrong.</p>
    </div>}
  </Card>;
}
