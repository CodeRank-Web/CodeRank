interface CacheEntry<T = unknown> {
  data: T;
  ts: number;
}

const store = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

export function getCachedJson<T>(url: string, maxAgeMs = 60_000): T | null {
  const hit = store.get(url);
  if (!hit) return null;
  if (Date.now() - hit.ts > maxAgeMs) return null;
  return hit.data as T;
}

export function setCachedJson<T>(url: string, data: T): void {
  store.set(url, { data, ts: Date.now() });
}

export async function fetchAndCacheJson<T>(
  url: string,
  options?: { force?: boolean; freshMs?: number }
): Promise<T> {
  const force = options?.force ?? false;
  const freshMs = options?.freshMs ?? 15_000;

  if (!force) {
    const existing = store.get(url);
    if (existing && Date.now() - existing.ts < freshMs) {
      return existing.data as T;
    }
    const pending = inflight.get(url);
    if (pending) {
      return pending as Promise<T>;
    }
  }

  const req = fetch(url, { cache: "no-store" })
    .then(async (res) => {
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Request failed (${res.status})`);
      }
      setCachedJson(url, data);
      return data as T;
    })
    .finally(() => {
      inflight.delete(url);
    });

  inflight.set(url, req);
  return req;
}
