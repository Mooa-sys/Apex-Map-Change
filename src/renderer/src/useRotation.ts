import { useCallback, useEffect, useRef, useState } from 'react';
import { rankedRotation, type RotationResponse } from '../../shared/mapRotation';

async function requestRotation(force: boolean): Promise<RotationResponse> {
  if (window.apexMap) return window.apexMap.getMapRotation(force);
  const response = await fetch(force ? '/api/ranked?force=true' : '/api/ranked', { cache: 'no-store' });
  return response.json();
}

export function useRotation() {
  const [now, setNow] = useState(Date.now);
  const [result, setResult] = useState<RotationResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef<{ force: boolean }>();

  const refresh = useCallback(async (force = false) => {
    // A minute tick must not replace a manual check or discard its feedback.
    if (request.current && (!force || request.current.force)) return;
    const active = { force };
    request.current = active;
    if (force) setRefreshing(true);
    try {
      const next = await requestRotation(force);
      if (request.current !== active) return;
      setResult(next);
      return !next.error && !next.isStale && next.data ? next.data.fetchedAt : null;
    } catch {
      if (request.current !== active) return;
      setResult(previous => ({
        data: previous?.data ?? null,
        checkedAt: previous?.checkedAt,
        error: 'ranked-sync-unavailable',
        isStale: true
      }));
      return null;
    } finally {
      if (request.current === active) {
        request.current = undefined;
        setNow(Date.now());
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      void refresh();
      timer = window.setTimeout(tick, 60_000 - time % 60_000);
    };
    tick();
    window.addEventListener('online', tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      request.current = undefined;
      window.clearTimeout(timer);
      window.removeEventListener('online', tick);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [refresh]);

  // While IPC catches up at a boundary, only display a slot with verified coverage.
  const snapshot = result?.data ?? null;
  const data = snapshot && (snapshot.current.startMs <= now && now < snapshot.current.endMs
    ? snapshot : rankedRotation([snapshot.current, ...snapshot.upcoming], now, snapshot.fetchedAt));
  return {
    data, now, checkedAt: result?.checkedAt, loading: !result,
    stale: Boolean(result?.isStale), refresh, refreshing
  };
}
