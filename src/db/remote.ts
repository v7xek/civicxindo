/**
 * Postgres sync (PostgREST / Supabase REST API).
 *
 * The browser's IndexedDB stays the app's working copy (instant reads, full offline support).
 * When VITE_DB_URL is set, every write to a shared table is pushed to Postgres, and changes made
 * on other devices are pulled every few seconds. Wallet files, drafts and the offline queue stay
 * on the device and are never sent.
 */
import type { Table, Transaction } from "dexie";
import { create } from "zustand";
import { db, getMeta, setMeta } from "./index";

const URL_ = (import.meta.env.VITE_DB_URL as string | undefined)?.replace(/\/$/, "");
const KEY = import.meta.env.VITE_DB_KEY as string | undefined;
export const remoteEnabled = !!URL_;
export const remoteHost = URL_ ? new URL(URL_).host : "";

export const SYNCED = ["schemes", "citizens", "officials", "departments", "applications", "notifications", "audit", "grievances", "batches"] as const;
type SyncedName = (typeof SYNCED)[number];

interface Row {
  tbl: SyncedName;
  id: string;
  data: Record<string, unknown>;
  deleted: boolean;
  updated_at?: string;
}

export const useSync = create<{ state: "off" | "connecting" | "synced" | "syncing" | "offline" | "error"; lastSync: string | null; error: string | null }>()(() => ({
  state: remoteEnabled ? "connecting" : "off",
  lastSync: null,
  error: null,
}));

// ---------- Change tracking ----------

const DIRTY_KEY = "cx-sync-dirty";
const hasStorage = typeof localStorage !== "undefined";
const dirty = new Set<string>(remoteEnabled && hasStorage ? JSON.parse(localStorage.getItem(DIRTY_KEY) || "[]") : []);
const keyOf = (tbl: string, id: string) => `${tbl}\u0001${id}`;
let seeding = false;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
const REMOTE_TX = "__cxRemote";

function markDirty(tbl: string, id: unknown, tx?: Transaction) {
  if (!remoteEnabled || seeding || id == null) return;
  if (tx && (tx as unknown as Record<string, unknown>)[REMOTE_TX]) return; // change came from Postgres
  dirty.add(keyOf(tbl, String(id)));
  localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void flush(), 300);
}

if (remoteEnabled) {
  for (const name of SYNCED) {
    const t = db.table(name);
    t.hook("creating", (pk, obj, tx) => markDirty(name, (obj as { id?: string }).id ?? pk, tx));
    t.hook("updating", (_mods, pk, _obj, tx) => markDirty(name, pk, tx));
    t.hook("deleting", (pk, _obj, tx) => markDirty(name, pk, tx));
  }
}

/** Run a local bulk write (seeding, reset) without pushing each row; call pushAll() afterwards if needed. */
export async function withoutSync<T>(fn: () => Promise<T>): Promise<T> {
  seeding = true;
  try {
    return await fn();
  } finally {
    seeding = false;
  }
}

// ---------- HTTP ----------

async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(`${URL_}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(KEY ? { apikey: KEY, Authorization: `Bearer ${KEY}` } : {}),
      ...(init.headers as Record<string, string>),
    },
  });
  if (!res.ok) throw new Error(`Database ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
}

// ---------- Push ----------

let flushing: Promise<void> | null = null;
export function flush(): Promise<void> {
  if (!remoteEnabled || !dirty.size) return Promise.resolve();
  if (flushing) return flushing;
  flushing = (async () => {
    const keys = [...dirty];
    const rows: Row[] = [];
    for (const k of keys) {
      const [tbl, id] = k.split("\u0001") as [SyncedName, string];
      const obj = await (db.table(tbl) as Table<Record<string, unknown>, string>).get(id);
      rows.push(obj ? { tbl, id, data: obj, deleted: false } : { tbl, id, data: {}, deleted: true });
    }
    try {
      for (let i = 0; i < rows.length; i += 500) {
        await api("/records", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(stripBlobs(rows.slice(i, i + 500))),
        });
      }
      for (const k of keys) dirty.delete(k);
      localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));
    } catch (e) {
      useSync.setState({ state: navigator.onLine ? "error" : "offline", error: (e as Error).message });
    }
  })().finally(() => (flushing = null));
  return flushing;
}

const stripBlobs = (rows: Row[]) => JSON.parse(JSON.stringify(rows, (_k, v) => (v instanceof Blob ? undefined : v))) as Row[];

/** Push every local row of the shared tables (used when this device seeds an empty database). */
export async function pushAll() {
  for (const name of SYNCED) {
    const ids = (await db.table(name).toCollection().primaryKeys()) as string[];
    ids.forEach((id) => dirty.add(keyOf(name, id)));
  }
  localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));
  await flush();
}

// ---------- Pull ----------

async function applyRows(rows: Row[]) {
  const usable = rows.filter((r) => (SYNCED as readonly string[]).includes(r.tbl) && !dirty.has(keyOf(r.tbl, r.id)));
  if (!usable.length) return 0;
  await db.transaction("rw", SYNCED.map((n) => db.table(n)), async (tx) => {
    (tx as unknown as Record<string, unknown>)[REMOTE_TX] = true;
    for (const r of usable) {
      const t = db.table(r.tbl);
      try {
        if (r.deleted) await t.delete(r.id);
        else await t.put(r.data);
      } catch {
        // A unique-index clash (e.g. the same reference number) keeps the local copy.
      }
    }
  });
  return usable.length;
}

async function pull(): Promise<number> {
  const cursor = await getMeta<string>("remoteCursor", "");
  // Re-read a 5 s overlap so rows committed slightly out of order are never missed (applying is idempotent).
  const since = cursor ? new Date(new Date(cursor).getTime() - 5000).toISOString() : "";
  let applied = 0;
  let last = cursor;
  for (let offset = 0; ; offset += 1000) {
    const q = `/records?select=*&order=updated_at.asc,tbl.asc,id.asc&limit=1000&offset=${offset}${since ? `&updated_at=gt.${encodeURIComponent(since)}` : ""}`;
    const rows = (await (await api(q)).json()) as Row[];
    applied += await applyRows(rows);
    if (rows.length) last = rows[rows.length - 1].updated_at!;
    if (rows.length < 1000) break;
  }
  if (last && last !== cursor) await setMeta("remoteCursor", last);
  return applied;
}

// ---------- Lifecycle ----------

let onChange: () => void = () => {};
let started = false;

/** First connection on this device: if the database is empty, seed it from here; otherwise adopt its data. */
async function connect() {
  const cursor = await getMeta<string>("remoteCursor", "");
  if (!cursor) {
    const probe = (await (await api("/records?select=id&limit=1")).json()) as unknown[];
    if (!probe.length) {
      await pushAll();
    } else {
      await withoutSync(() => db.transaction("rw", SYNCED.map((n) => db.table(n)), async () => {
        for (const n of SYNCED) await db.table(n).clear();
      }));
    }
  }
  await flush();
  await pull();
}

async function tick() {
  if (!navigator.onLine) return useSync.setState({ state: "offline" });
  try {
    useSync.setState({ state: "syncing" });
    await flush();
    const n = await pull();
    useSync.setState({ state: "synced", lastSync: new Date().toISOString(), error: null });
    if (n) onChange();
  } catch (e) {
    useSync.setState({ state: navigator.onLine ? "error" : "offline", error: (e as Error).message });
  }
}

/** Connects (waiting at most `timeoutMs`, so an unreachable database never blocks the app) and starts polling. */
export async function startSync(changed: () => void, timeoutMs = 5000) {
  if (!remoteEnabled || started) return;
  started = true;
  onChange = changed;
  const first = connect()
    .then(() => {
      useSync.setState({ state: "synced", lastSync: new Date().toISOString(), error: null });
      changed();
    })
    .catch((e) => useSync.setState({ state: navigator.onLine ? "error" : "offline", error: (e as Error).message }));
  await Promise.race([first, new Promise((r) => setTimeout(r, timeoutMs))]);
  setInterval(() => document.visibilityState === "visible" && void tick(), 4000);
  window.addEventListener("online", () => void tick());
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void tick());
}

/** Reset demo data everywhere: empty the shared database, then the caller reseeds and calls pushAll(). */
export async function clearRemote() {
  if (!remoteEnabled) return;
  dirty.clear();
  localStorage.setItem(DIRTY_KEY, "[]");
  await api("/records?tbl=not.is.null", { method: "DELETE" });
  await setMeta("remoteCursor", "");
}
