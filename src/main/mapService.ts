import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { rankedRotation, type RotationResponse } from '../shared/mapRotation';
import { validateRankedSlots, type RankedSlot } from '../shared/rankedSchedule';

export const DEFAULT_RANKED_API_URL = 'https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked';
const DAY = 86_400_000;
const GRACE = 2 * 60_000;
const RETRY = 15 * 60_000;

type Snapshot = { fetchedAt: string; checkedAt?: string; slots: RankedSlot[] };

export async function downloadSchedule(
  request: (url: string, init: RequestInit) => Promise<Response> = fetch
): Promise<string> {
  const response = await request(process.env.APEX_RANKED_API_URL?.trim() || DEFAULT_RANKED_API_URL, {
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw new Error('Ranked API unavailable');
  return response.text();
}

// 09:00 Beijing time is 01:00 UTC everywhere. Give the Worker two minutes to publish.
function latestSync(now: number): number {
  const published = new Date(now).setUTCHours(1, 0, 0, 0);
  return now < published + GRACE ? published - DAY : published;
}

function backoff(snapshot: Snapshot | null, now: number) {
  const cachedAt = snapshot ? Date.parse(snapshot.fetchedAt) : 0;
  const next = latestSync(now) + DAY;
  // A failed poll during the grace period should not delay a missing daily update.
  const retryAt = cachedAt < next ? Math.min(now + RETRY, next + GRACE) : now + RETRY;
  return { cachedAt, retryAt };
}

function isoTime(value: unknown, now: number): string | undefined {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    return undefined;
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp > now + 60_000) return undefined;
  return new Date(timestamp).toISOString();
}

function validateSnapshot(timestamp: unknown, slots: unknown, now: number): Snapshot {
  const fetchedAt = isoTime(timestamp, now);
  if (!fetchedAt) throw new Error('Invalid sync time');
  return { fetchedAt, slots: validateRankedSlots(slots, now) };
}

function parseResponse(json: string, now: number) {
  const { data, isStale, error } = JSON.parse(json);
  if (!Array.isArray(data?.upcoming) || typeof isStale !== 'boolean' ||
      (error !== null && typeof error !== 'string')) {
    throw new Error('Invalid ranked response');
  }
  const snapshot = validateSnapshot(data.fetchedAt, [data.current, ...data.upcoming], now);
  const stale = isStale || error !== null || Date.parse(snapshot.fetchedAt) < latestSync(now);
  return { snapshot, stale };
}

async function readSnapshot(file: string, now: number): Promise<Snapshot | null> {
  try {
    const { fetchedAt, slots, checkedAt } = JSON.parse(await readFile(file, 'utf8'));
    return { ...validateSnapshot(fetchedAt, slots, now), checkedAt: isoTime(checkedAt, now) };
  } catch {
    return null;
  }
}

async function saveSnapshot(file: string, snapshot: Snapshot) {
  await mkdir(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(temp, JSON.stringify(snapshot), 'utf8');
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export function createMapService(cacheFile: string, download: () => Promise<string> = downloadSchedule, clock = Date.now) {
  let pending: Promise<RotationResponse> | undefined;
  let checkedWorker = false;
  let forceRequested = false;
  let failure: ReturnType<typeof backoff> | undefined;

  async function read(): Promise<RotationResponse> {
    const now = clock();
    let snapshot = await readSnapshot(cacheFile, now);
    const cachedAt = snapshot ? Date.parse(snapshot.fetchedAt) : 0;
    // Another instance may have replaced our stale snapshot during backoff.
    if (failure && cachedAt > failure.cachedAt) failure = undefined;
    const due = failure ? now >= failure.retryAt : !snapshot || cachedAt < latestSync(now);
    if (!checkedWorker || forceRequested || due) {
      checkedWorker = true;
      let stale: boolean;
      try {
        const json = await download();
        const received = clock();
        const result = parseResponse(json, received);
        stale = result.stale || Date.parse(result.snapshot.fetchedAt) < cachedAt;
        // The Worker may return the same publication for many successful checks.
        if (!stale) result.snapshot.checkedAt = new Date(received).toISOString();
        if (!stale || !snapshot) {
          await saveSnapshot(cacheFile, result.snapshot);
          snapshot = result.snapshot;
        }
      } catch {
        stale = true;
      }
      failure = stale ? backoff(snapshot, clock()) : undefined;
    }
    const data = snapshot && rankedRotation(snapshot.slots, clock(), snapshot.fetchedAt);
    const failed = !data || Boolean(failure);
    return {
      data, checkedAt: snapshot?.checkedAt,
      isStale: Boolean(data && failed), error: failed ? 'ranked-sync-unavailable' : null
    };
  }

  function getRotation(force = false): Promise<RotationResponse> {
    // A manual refresh can join a poll while it is still reading the cache.
    forceRequested ||= force;
    pending ??= read().finally(() => {
      pending = undefined;
      forceRequested = false;
    });
    return pending;
  }

  return { getRotation };
}

export type MapService = ReturnType<typeof createMapService>;
