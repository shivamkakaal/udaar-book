import type { StateStorage } from 'zustand/middleware';

const DB_NAME = 'udhaar_book_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

export const LEGACY_RESCUE_KEY = 'udhaar_legacy_rescue_v1';
export const IDB_QUEUE_KEY = 'udhaar_offline_queue_v1';

// In-memory fallback only when IndexedDB is unavailable; never writes oversized ledger back to localStorage.
const memFallback = new Map<string, string>();

const IDB_TIMEOUT_MS = 2500;

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window) || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        cachedDbPromise = null;
        reject(new Error('IndexedDB open timeout'));
      }
    }, IDB_TIMEOUT_MS);
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onblocked = () => {
      cachedDbPromise = null;
      finish(() => reject(new Error('IndexedDB blocked')));
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        cachedDbPromise = null;
        db.close();
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      finish(() => resolve(db));
    };
    req.onerror = () => {
      cachedDbPromise = null;
      finish(() => reject(req.error ?? new Error('IndexedDB open failed')));
    };
  });
  cachedDbPromise = p;
  p.catch(() => {
    if (cachedDbPromise === p) cachedDbPromise = null;
  });
  return p;
}

async function idbGet(key: string): Promise<string | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('IndexedDB read timeout'));
      }
    }, IDB_TIMEOUT_MS);
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(typeof req.result === 'string' ? req.result : null);
    };
    req.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(req.error ?? new Error('IndexedDB read failed'));
    };
  });
}

async function idbSet(key: string, value: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('IndexedDB write timeout'));
      }
    }, IDB_TIMEOUT_MS);
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(value, key);
    tx.oncomplete = () => finish(() => resolve());
    tx.onerror = () => finish(() => reject(tx.error ?? new Error('IndexedDB write failed')));
    tx.onabort = () => finish(() => reject(tx.error ?? new Error('IndexedDB write aborted')));
  });
}

async function idbRemove(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('IndexedDB delete timeout'));
      }
    }, IDB_TIMEOUT_MS);
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(key);
    tx.oncomplete = () => finish(() => resolve());
    tx.onerror = () => finish(() => reject(tx.error ?? new Error('IndexedDB delete failed')));
  });
}

function safeLocalGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeLocalRemove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage removal errors
  }
}

function unionById<T extends { id?: unknown }>(primary: T[], secondary: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of primary) {
    const id = String(item?.id ?? '');
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(item);
    }
  }
  for (const item of secondary) {
    const id = String(item?.id ?? '');
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(item);
    }
  }
  return out;
}

/**
 * Combines two persisted Zustand payloads so local parties/transactions/purges from an unmigrated
 * localStorage snapshot are never overwritten before server sync confirms.
 */
export function mergePersistedPayloads(idbRaw: string, legacyRaw: string): string {
  try {
    const idbObj = JSON.parse(idbRaw) as { state?: Record<string, unknown>; version?: number };
    const legObj = JSON.parse(legacyRaw) as { state?: Record<string, unknown>; version?: number };
    const s1 = idbObj?.state ?? {};
    const s2 = legObj?.state ?? {};
    const purgedParties = Array.from(
      new Set([
        ...(Array.isArray(s1.purgedPartyIds) ? (s1.purgedPartyIds as string[]) : []),
        ...(Array.isArray(s2.purgedPartyIds) ? (s2.purgedPartyIds as string[]) : []),
      ])
    );
    const purgedTxs = Array.from(
      new Set([
        ...(Array.isArray(s1.purgedTxIds) ? (s1.purgedTxIds as string[]) : []),
        ...(Array.isArray(s2.purgedTxIds) ? (s2.purgedTxIds as string[]) : []),
      ])
    );
    const parties = unionById(
      Array.isArray(s1.parties) ? (s1.parties as Array<{ id?: unknown }>) : [],
      Array.isArray(s2.parties) ? (s2.parties as Array<{ id?: unknown }>) : []
    );
    const transactions = unionById(
      Array.isArray(s1.transactions) ? (s1.transactions as Array<{ id?: unknown }>) : [],
      Array.isArray(s2.transactions) ? (s2.transactions as Array<{ id?: unknown }>) : []
    );
    const adjustments = unionById(
      Array.isArray(s1.adjustments) ? (s1.adjustments as Array<{ id?: unknown }>) : [],
      Array.isArray(s2.adjustments) ? (s2.adjustments as Array<{ id?: unknown }>) : []
    );
    const cashbookEntries = unionById(
      Array.isArray(s1.cashbookEntries) ? (s1.cashbookEntries as Array<{ id?: unknown }>) : [],
      Array.isArray(s2.cashbookEntries) ? (s2.cashbookEntries as Array<{ id?: unknown }>) : []
    );
    return JSON.stringify({
      version: idbObj?.version ?? legObj?.version ?? 0,
      state: {
        ...s2,
        ...s1,
        parties,
        transactions,
        adjustments,
        cashbookEntries,
        purgedPartyIds: purgedParties,
        purgedTxIds: purgedTxs,
      },
    });
  } catch {
    return idbRaw || legacyRaw;
  }
}

export async function readIdbRaw(key: string): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    return await idbGet(key);
  } catch {
    return memFallback.get(key) ?? null;
  }
}

export async function writeIdbRaw(key: string, value: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    await idbSet(key, value);
    return true;
  } catch {
    memFallback.set(key, value);
    return false;
  }
}

export async function removeIdbRaw(key: string): Promise<void> {
  if (typeof window === 'undefined') return;
  memFallback.delete(key);
  try {
    await idbRemove(key);
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * IndexedDB-backed Zustand persist storage.
 * - Never writes full ledger back to 5MB localStorage (prevents QuotaExceededError).
 * - Preserves legacy localStorage snapshots in IDB rescue storage until Supabase sync completes.
 */
export const idbPersistStorage: StateStorage = {
  getItem: async (name: string): Promise<string | null> => {
    if (typeof window === 'undefined') return null;
    try {
      const fromIdb = await idbGet(name);
      const legacy = safeLocalGet(name);

      if (legacy !== null) {
        const combined = fromIdb !== null ? mergePersistedPayloads(fromIdb, legacy) : legacy;
        // Persist rescue snapshot first, then save active state in IDB before freeing localStorage quota
        await idbSet(LEGACY_RESCUE_KEY, legacy);
        await idbSet(name, combined);
        safeLocalRemove(name);
        return combined;
      }

      if (fromIdb !== null) {
        return fromIdb;
      }

      return memFallback.get(name) ?? null;
    } catch {
      const legacy = safeLocalGet(name);
      if (legacy !== null) {
        memFallback.set(LEGACY_RESCUE_KEY, legacy);
        memFallback.set(name, legacy);
      }
      return memFallback.get(name) ?? legacy;
    }
  },

  setItem: async (name: string, value: string): Promise<void> => {
    if (typeof window === 'undefined') return;
    memFallback.set(name, value);
    try {
      await idbSet(name, value);
      safeLocalRemove(name);
    } catch {
      // Never fall back to localStorage.setItem for the multi-MB ledger snapshot
    }
  },

  removeItem: async (name: string): Promise<void> => {
    if (typeof window === 'undefined') return;
    memFallback.delete(name);
    safeLocalRemove(name);
    try {
      await idbRemove(name);
    } catch {
      // Ignore cleanup errors
    }
  },
};
