"use client";

export type OfflineDraft = {
  id: string;
  entity: "invoice" | "voucher" | "mixing-order" | "note";
  label: string;
  payload: unknown;
  createdAt: string;
};

const DB_NAME = "paints-erp-offline";
const DB_VERSION = 2;
const STORE_DRAFTS = "drafts";
const STORE_CACHE = "api_cache";
const CACHE_SCOPE_KEY = "erp_cache_scope";
const CACHE_SCOPE_MIGRATION_KEY = "erp_cache_scope_v2";

export function setOfflineCacheScope(scope: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!localStorage.getItem(CACHE_SCOPE_MIGRATION_KEY)) {
      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (key?.startsWith("erp_cache:")) {
          localStorage.removeItem(key);
        }
      }
      localStorage.setItem(CACHE_SCOPE_MIGRATION_KEY, "1");
    }
    if (scope) {
      localStorage.setItem(CACHE_SCOPE_KEY, scope);
    } else {
      localStorage.removeItem(CACHE_SCOPE_KEY);
    }
  } catch (error) {
    console.warn("[offline cache] Unable to update cache scope", error);
  }
}

function scopedCacheKey(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    const scope = localStorage.getItem(CACHE_SCOPE_KEY);
    return scope ? `${scope}:${key}` : null;
  } catch (error) {
    console.warn("[offline cache] Unable to read cache scope", error);
    return null;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_CACHE)) {
        db.createObjectStore(STORE_CACHE, { keyPath: "key" });
      } else if (event.oldVersion < 2) {
        req.transaction?.objectStore(STORE_CACHE).clear();
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheApiResponse(key: string, data: unknown): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CACHE, "readwrite");
      tx.objectStore(STORE_CACHE).put({
        key,
        data,
        updatedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Fallback to localStorage for small entries
    try {
      localStorage.setItem(`erp_cache:${key}`, JSON.stringify({ data, updatedAt: new Date().toISOString() }));
    } catch {
      // ignore quota
    }
  }
}

export async function readCachedApiResponse<T>(key: string): Promise<T | null> {
  try {
    const db = await openDb();
    const record = await new Promise<{ data: T } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_CACHE, "readonly");
      const req = tx.objectStore(STORE_CACHE).get(key);
      req.onsuccess = () => resolve(req.result as { data: T } | undefined);
      req.onerror = () => reject(req.error);
    });
    if (record) return record.data;
  } catch {
    // fallback
  }
  try {
    const raw = localStorage.getItem(`erp_cache:${key}`);
    if (raw) {
      return (JSON.parse(raw) as { data: T }).data;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function saveOfflineDraft(draft: Omit<OfflineDraft, "id" | "createdAt">): Promise<OfflineDraft> {
  const full: OfflineDraft = {
    ...draft,
    id: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readwrite");
      tx.objectStore(STORE_DRAFTS).put(full);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = await listOfflineDrafts();
    localStorage.setItem("erp_offline_drafts", JSON.stringify([full, ...existing]));
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("erp-offline-drafts-changed"));
  }
  return full;
}

export async function listOfflineDrafts(): Promise<OfflineDraft[]> {
  try {
    const db = await openDb();
    return await new Promise<OfflineDraft[]>((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readonly");
      const req = tx.objectStore(STORE_DRAFTS).getAll();
      req.onsuccess = () => {
        const items = (req.result as OfflineDraft[]) ?? [];
        items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    try {
      const raw = localStorage.getItem("erp_offline_drafts");
      return raw ? (JSON.parse(raw) as OfflineDraft[]) : [];
    } catch {
      return [];
    }
  }
}

export async function removeOfflineDraft(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DRAFTS, "readwrite");
      tx.objectStore(STORE_DRAFTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const existing = await listOfflineDrafts();
    localStorage.setItem("erp_offline_drafts", JSON.stringify(existing.filter((d) => d.id !== id)));
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("erp-offline-drafts-changed"));
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const isGet = !init?.method || init.method.toUpperCase() === "GET";
  const cacheKey = isGet ? scopedCacheKey(url) : null;
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    const json = (await res.json()) as { ok: boolean; data?: T; error?: string };
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? `خطأ في الطلب (${res.status})`);
    }
    if (cacheKey) {
      void cacheApiResponse(cacheKey, json.data);
    }
    return json.data as T;
  } catch (error) {
    if (cacheKey && typeof navigator !== "undefined" && !navigator.onLine) {
      const cached = await readCachedApiResponse<T>(cacheKey);
      if (cached !== null) {
        return cached;
      }
    }
    throw error;
  }
}
