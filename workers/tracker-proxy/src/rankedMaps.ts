import { rankedRotation, type RotationResponse } from '../../../src/shared/mapRotation';
import {
  parseRankedPage, RANKED_URL, validateRankedSlots, type RankedSlot
} from '../../../src/shared/rankedSchedule';

const KEY = 'battle-royale-ranked:v1';
const DAY = 86_400_000;
const SYNC_UTC = 3_600_000;

type Snapshot = { fetchedAt: string; slots: RankedSlot[] };
export interface ScheduleStorage {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string): Promise<unknown>;
}

async function readSnapshot(storage: ScheduleStorage, now: number): Promise<Snapshot | null> {
  const value = await storage.get(KEY, 'json') as Partial<Snapshot> | null;
  if (typeof value?.fetchedAt !== 'string') return null;
  const fetched = Date.parse(value.fetchedAt);
  if (!Number.isFinite(fetched) || fetched > now + 60_000) return null;
  try {
    return { fetchedAt: value.fetchedAt, slots: validateRankedSlots(value.slots, now) };
  } catch {
    return null;
  }
}

export async function updateRankedMaps(storage: ScheduleStorage): Promise<Snapshot> {
  const response = await fetch(RANKED_URL, {
    headers: { accept: 'text/html' },
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw new Error(`Ranked schedule returned HTTP ${response.status}`);
  const html = await response.text();
  const now = Date.now();
  const slots = parseRankedPage(html, now);
  const snapshot = { fetchedAt: new Date(now).toISOString(), slots };
  // Write only after validating the entire schedule, keeping the last good copy on failure.
  await storage.put(KEY, JSON.stringify(snapshot));
  return snapshot;
}

export function rankedMapsResponse(snapshot: Snapshot, now = Date.now()): RotationResponse | null {
  const data = rankedRotation(snapshot.slots, now, snapshot.fetchedAt, 'Asia/Shanghai');
  if (!data) return null;
  const latestSync = Math.floor((now - SYNC_UTC - 120_000) / DAY) * DAY + SYNC_UTC;
  const isStale = Date.parse(snapshot.fetchedAt) < latestSync;
  return { data, isStale, error: isStale ? 'ranked-sync-delayed' : null };
}

export async function getRankedMaps(storage: ScheduleStorage): Promise<RotationResponse> {
  try {
    // Reads select the active slot at request time without scraping the site again.
    // Seed empty KV on first deployment or after the published window has ended.
    const snapshot = await readSnapshot(storage, Date.now()) ?? await updateRankedMaps(storage);
    const result = rankedMapsResponse(snapshot);
    if (result) return result;
  } catch (error) {
    console.error('Ranked schedule unavailable', error);
  }
  return { data: null, isStale: false, error: 'ranked-sync-unavailable' };
}
