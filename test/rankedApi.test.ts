import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { MapService } from '../src/main/mapService';
import { startRankedApi } from '../src/main/rankedApi';
import { rankedRotation } from '../src/shared/mapRotation';

async function setup() {
  const getRotation = vi.fn<MapService['getRotation']>();
  const api = await startRankedApi({ getRotation }, 0);
  onTestFinished(() => { api.close(); });
  return { api, getRotation };
}

describe('local ranked API', () => {
  it('returns the same JSON to desktop and GET clients and reserves forced refresh for the desktop', async () => {
    const { api, getRotation } = await setup();
    const now = Date.UTC(2026, 0, 1);
    const data = rankedRotation(
      [{ map: 'Olympus', startMs: now, endMs: now + 3_600_000 }], now, new Date(now).toISOString()
    );
    const rotation = { data, error: null, isStale: false };
    getRotation.mockResolvedValue(rotation);

    expect(api.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/ranked$/);
    const response = await fetch(api.url);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual(rotation);
    expect(await api.getRotation()).toEqual(rotation);
    expect(await api.getRotation(true)).toEqual(rotation);
    expect(getRotation.mock.calls).toEqual([[], [], [true]]);
  });

  it('returns 503 without data or if the service throws', async () => {
    const { api, getRotation } = await setup();
    const failure = { data: null, error: 'ranked-sync-unavailable', isStale: false };
    getRotation.mockResolvedValue(failure);
    const response = await fetch(api.url);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual(failure);
    expect(await api.getRotation()).toEqual(failure);
    getRotation.mockRejectedValueOnce(new Error('offline'));
    const unavailable = await fetch(api.url);
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual(failure);
  });

  it('rejects writes and force parameters without invoking the service', async () => {
    const { api, getRotation } = await setup();
    expect((await fetch(api.url, { method: 'POST' })).status).toBe(404);
    expect((await fetch(api.url + '?force=true')).status).toBe(404);
    expect(getRotation).not.toHaveBeenCalled();
  });
});
