import { useState, useEffect, useRef, useCallback } from 'react';
import DbWorldDownload from '@platform/android/DbWorldDownload';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { runDownloadBatch } from './downloadActions';

export function normalizeDownload(item = {}) {
  return {
    ...item,
    downloadId:       item.downloadId,
    title:            item.title || item.fileName || 'Download',
    fileName:         item.fileName || item.title || 'download',
    status:           item.status || 'running',
    progress:         Number.isFinite(item.progress) ? item.progress : 0,
    bytesDownloaded:  item.bytesDownloaded || 0,
    bytesTotal:       item.bytesTotal || 0,
    localUri:         item.localUri   || item.playableUri || item.path || '',
    playableUri:      item.playableUri || item.localUri   || item.path || '',
    mimeType:         item.mimeType   || '',
    thumbnailUrl:     item.thumbnailUrl || '',
    canPlay:          Boolean(item.canPlay),
    speedBytesPerSec: item.speedBytesPerSec || 0,
    etaSeconds:       item.etaSeconds ?? -1,
    startedAt:        item.startedAt || 0,
    completedAt:      item.completedAt || 0,
  };
}

function upsert(items, incoming) {
  const next  = normalizeDownload(incoming);
  const index = items.findIndex(d => d.downloadId === next.downloadId);
  if (index === -1) return [next, ...items];
  const updated = [...items];
  updated[index] = normalizeDownload({ ...updated[index], ...next });
  return updated;
}

export function useDownloads() {
  const [downloads, setDownloads] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [error, setError] = useState(null);
  const [wifiOnly,  setWifiOnly]  = useState(false);
  const [concurrency,    setConcurrencyState] = useState(1);
  const [maxConcurrency, setMaxConcurrency]   = useState(3);

  const refresh = useCallback(async () => {
    try {
      const res = await DbWorldDownload.listDownloads();
      setError(null);
      setDownloads(prev => {
        const prevById = new Map(prev.map(d => [d.downloadId, d]));
        return (res.downloads ?? []).map(item => {
          const next = normalizeDownload(item);
          // A full re-list drops transient client flags; carry "resuming" forward
          // until real progress arrives or the download settles.
          const old = prevById.get(next.downloadId);
          if (old?._resuming && (next.status === 'pending' || next.status === 'running')
              && !(next.speedBytesPerSec > 0)) {
            next._resuming = true;
          }
          return next;
        });
      });
    } catch (e) {
      setError(e);
      console.error('[useDownloads] fetch failed', e);
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial fetch + load settings
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    (async () => {
      try {
        const s = await DbWorldDownload.getSettings();
        setWifiOnly(Boolean(s?.wifiOnly));
        setConcurrencyState(1);
        setMaxConcurrency(1);
        await DbWorldDownload.setConcurrentLimit({ limit: 1 });
      } catch { /* web stub / older native — ignore */ }
    })();
  }, []);

  // Real-time events
  useEffect(() => {
    const listeners = [];
    let disposed = false;
    const listen = async (event, handler) => {
      const handle = await DbWorldDownload.addListener(event, handler);
      if (disposed) void handle.remove();
      else listeners.push(handle);
    };
    (async () => {
        // First byte after a resume → drop the transient "resuming" flag.
        await listen('downloadProgress', d =>
          setDownloads(prev => upsert(prev, {
            ...d,
            status: d.status || 'running',
            ...(d.speedBytesPerSec > 0 ? { _resuming: false } : {}),
          })));
        await listen('downloadStateChanged', d => {
          // Keep "resuming" through the pending→running churn; only a settled state
          // (paused/cancelled/failed/success) ends it. Progress (below) clears it too.
          const settled = ['paused', 'cancelled', 'failed', 'success'].includes(d.status);
          setDownloads(prev => upsert(prev, settled ? { ...d, _resuming: false } : d));
        });
        await listen('downloadComplete', d =>
          setDownloads(prev => upsert(prev, { ...d, status: 'success', progress: 100 })));
        await listen('downloadError', d =>
          setDownloads(prev => upsert(prev, { ...d, status: 'failed' })));
        await listen('downloadAdded', d =>
          setDownloads(prev => upsert(prev, { ...d, status: d.status || 'pending' })));
        await listen('downloadRemoved', d =>
          setDownloads(prev => prev.filter(x => x.downloadId !== d.downloadId)));
    })().catch(failure => {
      if (!disposed) setError(failure);
      console.error('[useDownloads] event subscription failed', failure);
    });
    return () => {
      disposed = true;
      listeners.forEach(listener => void listener.remove());
    };
  }, []);

  const downloadsRef = useRef(downloads);
  useEffect(() => { downloadsRef.current = downloads; }, [downloads]);

  useEffect(() => {
    let foreground = true;
    let disposed = false;
    let nativeListener;
    const visible = () => document.visibilityState !== 'hidden';
    const onVisible = () => { if (foreground && visible()) void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    if (Capacitor.getPlatform() === 'android') {
      void App.addListener('appStateChange', ({ isActive }) => {
        foreground = isActive;
        if (isActive) void refresh();
      }).then(listener => {
        if (disposed) void listener.remove();
        else nativeListener = listener;
      }).catch(failure => {
        if (!disposed) setError(failure);
        console.error('[useDownloads] lifecycle subscription failed', failure);
      });
    }
    const id = setInterval(() => {
      if (!foreground || !visible()) return;
      const hasActive = downloadsRef.current.some(
        d => d.status === 'running' || d.status === 'pending' || d.status === 'handed_off'
      );
      if (hasActive) refresh();
    }, 2000);
    return () => {
      disposed = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
      void nativeListener?.remove();
    };
  }, [refresh]);

  // Actions
  const pause = useCallback(async (id) => {
    // Optimistically zero speed/ETA so the UI reflects the pause instantly (no lingering decay).
    setDownloads(prev => prev.map(d => d.downloadId === id ? { ...d, status: 'paused', speedBytesPerSec: 0, etaSeconds: -1 } : d));
    try { await DbWorldDownload.pauseDownload({ downloadId: id }); }
    catch (failure) { await refresh(); throw failure; }
  }, [refresh]);

  // Resume: optimistically show a "resuming" state so the UI reacts instantly
  // instead of dwelling on "pending" while Fetch re-queues and negotiates the range.
  const resume = useCallback(async (id) => {
    setDownloads(prev => prev.map(d =>
      d.downloadId === id ? { ...d, _resuming: true, speedBytesPerSec: 0 } : d));
    try {
      await DbWorldDownload.resumeDownload({ downloadId: id });
      await refresh();
    }
    catch (failure) { await refresh(); throw failure; }
  }, [refresh]);

  // Cancel STOPS the transfer but keeps a 'cancelled' record (redownload-able).
  const cancel = useCallback(async (id) => {
    await DbWorldDownload.cancelDownload({ downloadId: id });
    setDownloads(prev => prev.map(d =>
      d.downloadId === id ? { ...d, status: 'cancelled', speedBytesPerSec: 0 } : d));
  }, []);

  const remove = useCallback(async (id, { deleteFile = true } = {}) => {
    await DbWorldDownload.deleteDownload({ downloadId: id, deleteFile });
    setDownloads(prev => prev.filter(d => d.downloadId !== id));
  }, []);

  const retry = useCallback(async (id) => {
    await DbWorldDownload.retryDownload({ downloadId: id });
    setDownloads(prev => prev.map(d => d.downloadId === id ? { ...d, status: 'pending' } : d));
  }, []);

  const pauseAll = useCallback(async () => {
    const ids = downloadsRef.current
      .filter(d => d.status === 'running' || d.status === 'pending')
      .map(d => d.downloadId);
    setDownloads(prev => prev.map(d =>
      (d.status === 'running' || d.status === 'pending')
        ? { ...d, status: 'paused', _resuming: false, speedBytesPerSec: 0 } : d));
    try {
      await runDownloadBatch(ids, id => DbWorldDownload.pauseDownload({ downloadId: id }));
    } finally { await refresh(); }
  }, [refresh]);

  const resumeAll = useCallback(async () => {
    const ids = downloadsRef.current.filter(d => d.status === 'paused').map(d => d.downloadId);
    setDownloads(prev => prev.map(d =>
      d.status === 'paused' ? { ...d, _resuming: true, speedBytesPerSec: 0 } : d));
    try {
      await runDownloadBatch(ids, id => DbWorldDownload.resumeDownload({ downloadId: id }));
    } finally { await refresh(); }
  }, [refresh]);

  const toggleWifiOnly = useCallback(async (next) => {
    setWifiOnly(next);
    try {
      await DbWorldDownload.setNetworkPolicy({ wifiOnly: next });
      await refresh();
    } catch (e) {
      console.error('[useDownloads] setNetworkPolicy failed', e);
      setError(e);
      setWifiOnly(prev => !prev); // revert on failure
    }
  }, [refresh]);

  const setConcurrency = useCallback(async (next) => {
    const prev = concurrency;
    setConcurrencyState(next); // optimistic
    try {
      const res = await DbWorldDownload.setConcurrentLimit({ limit: 1 });
      if (Number.isFinite(res?.concurrentLimit)) setConcurrencyState(res.concurrentLimit);
    } catch (e) {
      console.error('[useDownloads] setConcurrentLimit failed', e);
      setConcurrencyState(prev); // revert on failure
    }
  }, [concurrency]);

  return {
    downloads, loading, error, refresh,
    wifiOnly, toggleWifiOnly,
    concurrency, maxConcurrency, setConcurrency,
    actions: { pause, resume, cancel, remove, retry, pauseAll, resumeAll },
  };
}
