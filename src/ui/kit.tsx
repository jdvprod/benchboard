/** Shared building blocks used on every screen. */
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { esc, PRINT_CSS, printHtml } from "./print";
import { state, useVersion } from "../data/store";

export function Card({ title, actions, children, className = "", id, noPdf }: { title?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; id?: string; noPdf?: boolean }) {
  // any card with a stats table gets a PDF button: the table, its title and notes, on a clean printable page
  const ref = useRef<HTMLElement>(null), [tbl, setTbl] = useState(false);
  useLayoutEffect(() => { if (noPdf || !title) return; const has = !!ref.current?.querySelector(".tbl table"); if (has !== tbl) setTbl(has); });
  return (
    <section className={"card " + className} id={id} ref={ref}>
      {(title || actions) && <div className="hd"><h3>{title}</h3>{(actions || tbl) && <div className="row">{actions}{tbl && <button type="button" className="btn sm ghost card-pdf" title="Print this table, or save it as a PDF" aria-label={`PDF of ${typeof title === "string" ? title : "this table"}`} onClick={() => ref.current && printCard(ref.current)}>PDF</button>}</div>}</div>}
      {children}
    </section>
  );
}

/** One card's tables as a printable page (the browser's print dialog has "Save as PDF"). */
export function printCard(el: HTMLElement) {
  const title = el.querySelector(".hd h3")?.textContent || "Stats";
  const parts: string[] = [];
  el.querySelectorAll(".tbl table, .keys, p.keys").forEach((n) => {
    const c = n.cloneNode(true) as HTMLElement;
    c.querySelectorAll("button, input, select, svg, .no-print").forEach((x) => { if (x.tagName === "BUTTON" && x.textContent) x.replaceWith(document.createTextNode(x.textContent)); else x.remove(); });
    c.querySelectorAll("[style]").forEach((x) => x.removeAttribute("style"));
    parts.push(c.tagName === "TABLE" ? c.outerHTML : `<p class="mut">${esc(c.textContent)}</p>`);
  });
  const who = document.querySelector(".pagehead h1")?.textContent || document.title;
  printHtml(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${PRINT_CSS}td,th{text-align:right}td:first-child,th:first-child,.l{text-align:left}</style></head><body><main><h1>${esc(title)}</h1><p class="mut">${esc(who)} · ${esc(new Date().toLocaleDateString())}</p>${parts.join("")}<footer>FloorCall</footer></main></body></html>`);
}

export function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={String(v)} type="button" aria-pressed={v === value} onClick={(e) => { onChange(v); const el = e.currentTarget, row = el.parentElement; if (row && row.scrollWidth > row.clientWidth) row.scrollTo({ left: el.offsetLeft - row.clientWidth / 2 + el.offsetWidth / 2, behavior: "smooth" }); }}>{l}</button>)}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <label className="switch"><input type="checkbox" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><i /></label>;
}

export function SetRow({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return <div className="setrow"><div className="t"><b>{title}</b>{sub && <span>{sub}</span>}</div>{children}</div>;
}

export function Kpi({ label, value, sub, color, delta }: { label: string; value: ReactNode; sub?: ReactNode; color?: string; delta?: { text: string; better: boolean | null } | null }) {
  return <div className="kpi"><div className="label">{label}</div><div className="v" style={color ? { color } : undefined}>{value}</div>
    {delta && <div className={"dl " + (delta.better === true ? "up" : delta.better === false ? "down" : "")}>{delta.text}</div>}
    {sub && <div className="s">{sub}</div>}</div>;
}

/** A button that asks for a second tap before doing something destructive. */
export function ConfirmButton({ children, confirmText = "Tap again to confirm", onConfirm, className = "btn sm" }: { children: ReactNode; confirmText?: string; onConfirm: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);
  return <button type="button" className={className + (armed ? " danger" : "")} onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>{armed ? confirmText : children}</button>;
}

export function Toast() {
  useVersion();
  const [shown, setShown] = useState<typeof state.toast>(null);
  const last = useRef(0);
  const t = state.toast;
  useEffect(() => {
    if (t && t.at !== last.current) {
      // time left is measured from when the toast was raised, so changing pages doesn't bring an old one back
      last.current = t.at; const left = t.at + (t.action ? 6000 : 1800) - Date.now();
      if (left <= 0) { setShown(null); return; }
      setShown(t); const h = setTimeout(() => setShown(null), left); return () => clearTimeout(h);
    }
  }, [t]);
  return shown ? <div className="toast" role="status">{shown.msg}{shown.action && <button className="toast-act" onClick={() => { shown.action!.fn(); setShown(null); }}>{shown.action.label}</button>}</div> : null;
}

/** Renders simple AI text: "Title:" lines become headings, "- " lines become bullets. */
export function RichText({ text }: { text: string }) {
  const out: ReactNode[] = []; let list: string[] = [];
  const bold = (s: string) => s.split(/(\*\*[^*]+\*\*)/).map((x, i) => (x.startsWith("**") ? <strong key={i}>{x.slice(2, -2)}</strong> : x));
  const flushList = () => { if (list.length) out.push(<ul key={"u" + out.length}>{list.map((l, i) => <li key={i}>{bold(l)}</li>)}</ul>); list = []; };
  for (const raw of text.split("\n")) {
    const m = raw.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (m) { list.push(m[1]); continue; }
    flushList();
    const t = raw.replace(/^#+\s*/, "").replace(/\*\*/g, "").trim(); if (!t) continue;
    if (/^[^.!?]{2,44}:$/.test(t)) out.push(<p key={out.length} className="sec"><strong>{t.slice(0, -1)}</strong></p>);
    else { const mm = t.match(/^([A-Z][A-Za-z' ]{1,14}):\s*(.*)$/); out.push(<p key={out.length}>{mm ? <><strong>{mm[1]}:</strong> {mm[2]}</> : t}</p>); }
  }
  flushList();
  return <div className="aitext">{out}</div>;
}

export function fmtDate(s: string) {
  if (!s) return "";
  const [y, m, d] = s.split("-").map(Number);
  try { return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); } catch { return s; }
}

export function download(filename: string, data: BlobPart, type = "application/octet-stream") {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function copyText(text: string): Promise<boolean> {
  try { return navigator.clipboard.writeText(text).then(() => true, () => false); } catch { return Promise.resolve(false); }
}

/** "1 match", "3 matches" */
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
