/** Saved reps' poses, kept on this device only (in their own small database, never synced): what before-and-after
 * needs to replay an earlier rep. Falls back to memory when the browser blocks storage. */
import type { RepPose } from "./compare";

const NAME = "fc-poses", mem = new Map<string, RepPose>();
let dbp: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  return (dbp ||= new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const r = indexedDB.open(NAME, 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains("reps")) r.result.createObjectStore("reps", { keyPath: "id" }); };
      r.onsuccess = () => resolve(r.result); r.onerror = r.onblocked = () => resolve(null);
    } catch { resolve(null); }
  }));
}
const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> => {
  const db = await open(); if (!db) return null;
  return new Promise((res) => { try { const q = fn(db.transaction("reps", mode).objectStore("reps")); q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch { res(null); } });
};
export async function keepRep(r: RepPose) { mem.set(r.id, r); await tx("readwrite", (s) => s.put(r)); }
export async function getRep(id: string): Promise<RepPose | null> { return mem.get(id) || (await tx<RepPose>("readonly", (s) => s.get(id))) || null; }
/** Which of these reps have a pose kept here. */
export async function keptIds(ids: string[]): Promise<Set<string>> {
  const all = (await tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys())) || [];
  return new Set([...mem.keys(), ...all.map(String)].filter((x) => ids.includes(x)));
}
export async function dropRep(id: string) { mem.delete(id); await tx("readwrite", (s) => s.delete(id)); }
export function eraseRepStore(): Promise<void> {
  mem.clear(); dbp = null;
  return new Promise((done) => { try { const r = indexedDB.deleteDatabase(NAME); r.onsuccess = r.onerror = r.onblocked = () => done(); } catch { done(); } });
}
