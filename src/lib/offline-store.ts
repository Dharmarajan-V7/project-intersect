/**
 * Browser-only IndexedDB / localStorage cache & offline sync queue.
 * Caches today's outlets and 5-item checklists for weak networks, stores local
 * checklist answers and "Couldn't meet" reports (with photo data URLs), and
 * exposes what is unsynced so BDMs always see sync status.
 */

export interface CachedOutletData {
  outletId: string;
  outletCode: string;
  outletName: string | null;
  outletType: string;
  ownerName: string | null;
  phone: string | null;
  creditTerm: string;
  creditDays: number | null;
  cachedAt: string;
}

export interface OfflineQueueItem {
  clientTempId: string;
  kind: 'checklist_draft' | 'could_not_meet';
  outletId: string;
  outletCode: string;
  outletName: string | null;
  visitId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
  lastError?: string;
}

const CACHE_KEY = 'intersect_offline_cache_v1';
const QUEUE_KEY = 'intersect_offline_queue_v1';

function hasStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function saveTodayCache(outlets: CachedOutletData[], checklistsByType: Record<string, unknown[]>) {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        cachedAt: new Date().toISOString(),
        outlets,
        checklistsByType,
      })
    );
  } catch {
    // Storage full or unavailable (e.g. private browsing restrictions)
  }
}

export function loadTodayCache(): {
  cachedAt: string;
  outlets: CachedOutletData[];
  checklistsByType: Record<string, unknown[]>;
} | null {
  if (!hasStorage()) return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function getOfflineQueue(): OfflineQueueItem[] {
  if (!hasStorage()) return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
}

function setOfflineQueue(items: OfflineQueueItem[]) {
  if (!hasStorage()) return;
  window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent('intersect-queue-updated', { detail: items.length }));
}

export function enqueueOfflineItem(item: OfflineQueueItem) {
  const existing = getOfflineQueue().filter((q) => q.clientTempId !== item.clientTempId);
  existing.push(item);
  setOfflineQueue(existing);
}

export function removeOfflineItem(clientTempId: string) {
  setOfflineQueue(getOfflineQueue().filter((q) => q.clientTempId !== clientTempId));
}

export function updateOfflineItemError(clientTempId: string, lastError: string) {
  setOfflineQueue(
    getOfflineQueue().map((q) => (q.clientTempId === clientTempId ? { ...q, lastError } : q))
  );
}

export async function syncOfflineQueue(): Promise<{ synced: number; failed: number }> {
  const items = getOfflineQueue();
  let synced = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const endpoint =
        item.kind === 'could_not_meet'
          ? '/api/visits/could-not-meet'
          : '/api/visits/checklist';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...item.payload,
          clientTempId: item.clientTempId,
          savedOffline: true,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        updateOfflineItemError(item.clientTempId, data.error ?? `HTTP ${res.status}`);
        failed++;
      } else {
        removeOfflineItem(item.clientTempId);
        synced++;
      }
    } catch {
      updateOfflineItemError(item.clientTempId, 'Still offline — will retry');
      failed++;
    }
  }

  return { synced, failed };
}
