'use client';

import { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, CloudUpload } from 'lucide-react';
import {
  getOfflineQueue,
  saveTodayCache,
  syncOfflineQueue,
  type CachedOutletData,
  type OfflineQueueItem,
} from '@/lib/offline-store';

export function OfflineSyncBanner({
  cacheOutlets,
  cacheChecklistsByType,
}: {
  cacheOutlets?: CachedOutletData[];
  cacheChecklistsByType?: Record<string, unknown[]>;
}) {
  const [online, setOnline] = useState(true);
  const [queue, setQueue] = useState<OfflineQueueItem[]>([]);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    setOnline(navigator.onLine);
    setQueue(getOfflineQueue());

    if (cacheOutlets && cacheChecklistsByType) {
      saveTodayCache(cacheOutlets, cacheChecklistsByType);
    }

    const handleOnline = async () => {
      setOnline(true);
      if (getOfflineQueue().length > 0) {
        setSyncing(true);
        await syncOfflineQueue();
        setQueue(getOfflineQueue());
        setSyncing(false);
      }
    };
    const handleOffline = () => setOnline(false);
    const handleQueue = () => setQueue(getOfflineQueue());

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('intersect-queue-updated', handleQueue);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('intersect-queue-updated', handleQueue);
    };
  }, [cacheOutlets, cacheChecklistsByType]);

  async function handleManualSync() {
    setSyncing(true);
    await syncOfflineQueue();
    setQueue(getOfflineQueue());
    setSyncing(false);
  }

  if (online && queue.length === 0) return null;

  return (
    <div className="mb-3 space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold">
          {!online ? <WifiOff className="h-4 w-4" /> : <CloudUpload className="h-4 w-4" />}
          <span>
            {!online ? 'Offline mode — cached outlets available' : `${queue.length} unsynced item(s)`}
          </span>
        </div>
        {queue.length > 0 && online && (
          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white"
          >
            <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        )}
      </div>

      {queue.length > 0 && (
        <ul className="space-y-1 border-t border-amber-200/70 pt-2">
          {queue.map((item) => (
            <li key={item.clientTempId} className="flex items-center justify-between gap-2">
              <span className="truncate">
                <strong>{item.outletCode}</strong> —{' '}
                {item.kind === 'could_not_meet' ? "Couldn't meet" : 'Checklist draft'}
              </span>
              <span className="shrink-0 text-[10px] text-amber-700">
                {item.lastError ?? 'Pending sync'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
