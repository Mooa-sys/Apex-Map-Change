import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createMapService, DEFAULT_RANKED_API_URL, downloadSchedule } from '../src/main/mapService';

const start = Date.UTC(2026, 0, 13, 1);
const tomorrow = Date.UTC(2026, 0, 14, 1);
const minute = 60_000;
const slot = 240 * minute;

function payload(fetchedAt = start, first = 'E-District') {
  const maps = [first, 'Kings Canyon', "World's Edge"];
  const [current, ...upcoming] = Array.from({ length: 13 }, (_, i) => {
    const startMs = start + (Math.floor((fetchedAt - start) / slot) + i) * slot;
    return { map: maps[i % maps.length], startMs, endMs: startMs + slot, mapZh: 'ignore', start: 'ignore' };
  });
  return { data: { current, upcoming, fetchedAt: new Date(fetchedAt).toISOString() }, isStale: false, error: null };
}

async function setup() {
  vi.stubEnv('APEX_CNB_REPO', '');
  vi.stubEnv('APEX_GITCODE_REPO', '');
  vi.stubEnv('APEX_RANKED_API_URL', '');
  onTestFinished(() => { vi.unstubAllEnvs(); });
  const directory = await mkdtemp(join(tmpdir(), 'apex-ranked-'));
  const file = join(directory, 'ranked.json');
  onTestFinished(async () => {
    await rm(file, { force: true });
    await rmdir(directory);
  });

  const clock = vi.fn(() => start);
  const download = vi.fn(async () => JSON.stringify(payload(clock())));
  const open = () => createMapService(file, download, clock);
  return { file, clock, download, open, service: open() };
}

describe('ranked map service', () => {
  it('looks for the latest schedule on GitCode while CNB is still on yesterday’s publication', async () => {
    const { service, clock, download } = await setup();
    clock.mockReturnValue(tomorrow + 2 * minute);
    vi.stubEnv('APEX_CNB_REPO', 'team/maps');
    vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
    download.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(JSON.stringify(payload(start)))
      .mockResolvedValueOnce(JSON.stringify(payload(tomorrow, 'Olympus')));
    expect(await service.getRotation()).toMatchObject({ isStale: false, data: { current: { map: 'Olympus' } } });
    expect(download).toHaveBeenCalledTimes(3);
  });

  it('uses CNB first after a timeout and keeps GitCode available if CNB is invalid', async () => {
    const { service, download } = await setup();
    vi.stubEnv('APEX_CNB_REPO', 'example/apex-map-data');
    vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
    download.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce('<html>error</html>');
    expect((await service.getRotation()).isStale).toBe(false);
    expect(download.mock.calls).toEqual([
      [DEFAULT_RANKED_API_URL, 3000],
      ['https://cnb.cool/example/apex-map-data/-/git/raw/main/ranked.json', 4500],
      ['https://api.gitcode.com/api/v5/repos/owner/apex-data/raw/ranked.json', 4500]
    ]);
  });

  it('uses the desktop network transport without sending cookies or following redirects', async () => {
    vi.stubEnv('APEX_RANKED_API_URL', '');
    onTestFinished(() => { vi.unstubAllEnvs(); });
    const request = vi.fn(async (_url: string, _init: RequestInit) => new Response('schedule'));
    expect(await downloadSchedule(request)).toBe('schedule');
    expect(request).toHaveBeenCalledWith(DEFAULT_RANKED_API_URL, expect.objectContaining({
      credentials: 'omit', redirect: 'error', cache: 'no-store'
    }));
  });

  it('requests JSON from the Worker or a configured route and handles HTTP errors', async () => {
    const { file, clock } = await setup();
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(payload())))
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }));
    vi.stubGlobal('fetch', request);
    vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const client = createMapService(file, undefined, clock);
    expect((await client.getRotation()).isStale).toBe(false);
    expect(request).toHaveBeenCalledWith(DEFAULT_RANKED_API_URL, expect.objectContaining({
      headers: { Accept: 'application/json' }
    }));
    const localUrl = 'http://127.0.0.1:8787/api/ranked';
    vi.stubEnv('APEX_RANKED_API_URL', localUrl);
    expect((await client.getRotation(true)).isStale).toBe(true);
    expect(request.mock.calls[1][0]).toBe(localUrl);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('falls back once on a timeout, validates the whole schedule and selects the current slot locally', async () => {
    const { file, clock } = await setup();
    clock.mockReturnValue(start + slot);
    vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
    const request = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
      .mockResolvedValueOnce(new Response(JSON.stringify(payload()), {
        headers: { 'Content-Type': 'application/octet-stream' }
      }));
    vi.stubGlobal('fetch', request);
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const service = createMapService(file, undefined, clock);
    const first = service.getRotation();
    expect(service.getRotation(true)).toBe(first);
    expect(await first).toMatchObject({ isStale: false, error: null, data: { current: { map: 'Kings Canyon' } } });
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      DEFAULT_RANKED_API_URL, 'https://api.gitcode.com/api/v5/repos/owner/apex-data/raw/ranked.json'
    ]);
    expect(request.mock.calls[1][1]).toMatchObject({
      credentials: 'omit', redirect: 'error', cache: 'no-store', signal: expect.any(AbortSignal)
    });
    clock.mockReturnValue(start + 2 * slot);
    expect((await service.getRotation()).data?.current.map).toBe("World's Edge");
    expect(request).toHaveBeenCalledTimes(2);
    expect(JSON.parse(await readFile(file, 'utf8')).slots).toHaveLength(13);
  });

  it('tries the mirror on malformed responses and never replaces a newer cache with an old mirror', async () => {
    const { clock, download, service } = await setup();
    vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
    clock.mockReturnValue(start + 5 * minute);
    download.mockResolvedValueOnce(JSON.stringify({ data: null }));
    expect((await service.getRotation()).isStale).toBe(false);
    expect(download).toHaveBeenNthCalledWith(1, DEFAULT_RANKED_API_URL, 3000);
    expect(download).toHaveBeenNthCalledWith(2, 'https://api.gitcode.com/api/v5/repos/owner/apex-data/raw/ranked.json', 9000);
    download.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(JSON.stringify(payload(start, 'Olympus')));
    expect(await service.getRotation(true)).toMatchObject({ isStale: true, data: { current: { map: 'E-District' } } });
    expect(download).toHaveBeenCalledTimes(4);
    expect((await service.getRotation(true)).isStale).toBe(false);
    expect(download).toHaveBeenCalledTimes(5);
    expect(download).toHaveBeenLastCalledWith(DEFAULT_RANKED_API_URL, 3000);
  });

  it('recomputes freshness for a static mirror and rejects a schedule past its last slot', async () => {
    const { clock, download, service } = await setup();
    vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
    download.mockResolvedValue(JSON.stringify(payload())).mockResolvedValueOnce('invalid');
    clock.mockReturnValue(tomorrow + 2 * minute);
    expect(await service.getRotation()).toMatchObject({ isStale: true, data: { current: { startMs: tomorrow } } });
    clock.mockReturnValue(start + 13 * slot);
    expect((await service.getRotation()).data).toBeNull();
    expect(download).toHaveBeenCalledTimes(4);
  });

  it('shares concurrent downloads and advances at the published boundary without fetching again', async () => {
    const { service, clock, download, file } = await setup();
    clock.mockReturnValue(start + 3 * minute);
    download.mockResolvedValueOnce(JSON.stringify(payload(start)));
    const results = await Promise.all([service.getRotation(), service.getRotation(), service.getRotation(true)]);
    for (const response of results) {
      expect(response).toMatchObject({
        error: null, isStale: false,
        data: { current: {
          map: 'E-District', mapZh: '电力区域', startMs: start, endMs: start + slot,
          start: new Date(start).toTimeString().slice(0, 5)
        } }
      });
      expect(response.data?.upcoming).toHaveLength(12);
    }
    const snapshot = JSON.parse(await readFile(file, 'utf8'));
    expect(snapshot.fetchedAt).toBe(new Date(start).toISOString());
    expect(snapshot.slots).toHaveLength(13);
    expect(snapshot.slots[0]).toEqual({ map: 'E-District', startMs: start, endMs: start + slot });

    clock.mockReturnValue(start + slot - 1);
    expect((await service.getRotation()).data?.current.map).toBe('E-District');
    clock.mockReturnValue(start + slot);
    expect((await service.getRotation()).data?.current.map).toBe('Kings Canyon');
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('records successful checks separately from the publication time and preserves them offline', async () => {
    const { service, open, clock, download } = await setup();
    const published = new Date(start).toISOString();
    const checked = new Date(start + 4 * minute).toISOString();
    const rechecked = new Date(start + 42 * minute).toISOString();
    download.mockResolvedValue(JSON.stringify({ ...payload(), checkedAt: published }));
    clock.mockReturnValue(start + 4 * minute);
    expect(await service.getRotation()).toMatchObject({ checkedAt: checked, data: { fetchedAt: published } });

    clock.mockReturnValue(start + 5 * minute);
    expect((await service.getRotation()).checkedAt).toBe(checked);
    expect(download).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(start + 42 * minute);
    expect(await service.getRotation(true)).toMatchObject({
      checkedAt: rechecked, data: { fetchedAt: published }, isStale: false, error: null
    });
    expect(download).toHaveBeenCalledTimes(2);

    clock.mockReturnValue(start + 43 * minute);
    download.mockRejectedValueOnce(new Error('offline'));
    expect(await open().getRotation()).toMatchObject({ checkedAt: rechecked, isStale: true });
    for (const invalid of [{ ...payload(), isStale: true }, { ...payload(), error: 'delayed' }, null]) {
      download.mockResolvedValueOnce(JSON.stringify(invalid));
      expect(await service.getRotation(true)).toMatchObject({ checkedAt: rechecked, isStale: true });
    }
  });

  it('does not roll back or mark an older publication from the same day as a successful check', async () => {
    const { service, clock, download } = await setup();
    clock.mockReturnValue(start + 20 * minute);
    const initial = await service.getRotation();
    clock.mockReturnValue(start + 21 * minute);
    download.mockResolvedValueOnce(JSON.stringify(payload(start, 'Olympus')));
    expect(await service.getRotation(true)).toMatchObject({
      checkedAt: initial.checkedAt, isStale: true, data: { fetchedAt: initial.data!.fetchedAt, current: { map: 'E-District' } }
    });
  });

  it('checks the Worker on every launch, falls back to the disk cache and picks up an external refresh', async () => {
    const { service, clock, download, open } = await setup();
    await service.getRotation();
    clock.mockReturnValue(start + minute);
    const other = open();
    download.mockRejectedValueOnce(new Error('offline'));
    expect(await other.getRotation()).toMatchObject({ isStale: true, data: { current: { map: 'E-District' } } });
    expect(download).toHaveBeenCalledTimes(2);

    download.mockRejectedValueOnce(new Error('offline'));
    expect((await service.getRotation(true)).isStale).toBe(true);
    clock.mockReturnValue(start + 2 * minute);
    download.mockResolvedValueOnce(JSON.stringify(payload(start + 2 * minute, 'Olympus')));
    await other.getRotation(true);
    expect(await service.getRotation()).toMatchObject({
      data: { current: { map: 'Olympus' }, fetchedAt: new Date(start + 2 * minute).toISOString() },
      error: null, isStale: false
    });
    clock.mockReturnValue(start + 17 * minute);
    await service.getRotation();
    expect(download).toHaveBeenCalledTimes(4);
  });

  it('upgrades an in-flight cache read to one download when a manual refresh joins', async () => {
    const { service, download } = await setup();
    await service.getRotation();
    download.mockResolvedValueOnce(JSON.stringify(payload(start, 'Olympus')));
    const results = await Promise.all([service.getRotation(), service.getRotation(true), service.getRotation(true)]);
    for (const response of results) expect(response.data?.current.map).toBe('Olympus');
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('keeps a failed manual refresh stale and retries after 15 minutes even if today was synced', async () => {
    const { service, clock, download } = await setup();
    await service.getRotation();
    download.mockRejectedValueOnce(new Error('offline'));
    const failed = await service.getRotation(true);
    expect(failed.isStale).toBe(true);
    for (const elapsed of [minute, 15 * minute - 1]) {
      clock.mockReturnValue(start + elapsed);
      expect(await service.getRotation()).toMatchObject({ isStale: true, error: failed.error });
    }
    expect(download).toHaveBeenCalledTimes(2);
    clock.mockReturnValue(start + 15 * minute);
    expect(await service.getRotation()).toMatchObject({ error: null, isStale: false });
    expect(download).toHaveBeenCalledTimes(3);
  });

  it('refreshes at 09:02 Beijing time regardless of local time and accepts the 09:00 publication', async () => {
    const { service, clock, download } = await setup();
    clock.mockReturnValue(start + 120 * minute);
    await service.getRotation();
    clock.mockReturnValue(tomorrow + 2 * minute - 1);
    await service.getRotation();
    expect(download).toHaveBeenCalledTimes(1);

    clock.mockReturnValue(tomorrow + 2 * minute);
    download.mockResolvedValueOnce(JSON.stringify(payload(tomorrow, 'Olympus')));
    expect((await service.getRotation()).data?.current.map).toBe('Olympus');
    await service.getRotation();
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('uses a valid stale Worker response on first launch and backs off if yesterday is still published', async () => {
    const { service, clock, download } = await setup();
    clock.mockReturnValue(tomorrow + minute);
    download.mockResolvedValueOnce(JSON.stringify({ ...payload(), isStale: true }));
    const stale = await service.getRotation();
    expect(stale).toMatchObject({ isStale: true, data: { current: { startMs: tomorrow } } });
    expect(stale.checkedAt).toBeUndefined();

    clock.mockReturnValue(tomorrow + 2 * minute);
    download.mockResolvedValueOnce(JSON.stringify(payload(start, 'Olympus')));
    const expired = await service.getRotation();
    expect(expired).toMatchObject({ isStale: true, data: { current: { map: 'E-District' } } });
    expect(expired.checkedAt).toBeUndefined();
    clock.mockReturnValue(tomorrow + 3 * minute);
    expect((await service.getRotation()).isStale).toBe(true);
    expect(download).toHaveBeenCalledTimes(2);
    clock.mockReturnValue(tomorrow + 17 * minute);
    expect((await service.getRotation()).isStale).toBe(false);
    expect(download).toHaveBeenCalledTimes(3);
  });

  it('discards invalid Worker timestamps, gaps and errors instead of replacing a good cache', async () => {
    const { service, download, file } = await setup();
    await service.getRotation();
    const saved = await readFile(file, 'utf8');
    const result = payload(start, 'Olympus');
    const { current, upcoming } = result.data;
    for (const invalid of [
      { ...result, data: null }, { ...result, error: 'unavailable' }, { ...result, isStale: true },
      { ...result, data: { ...result.data, fetchedAt: '2026-01-13' } },
      { ...result, data: { ...result.data, fetchedAt: new Date(start + 2 * minute).toISOString() } },
      { ...result, data: { ...result.data, current: { ...current, map: '' } } },
      { ...result, data: { ...result.data, upcoming: upcoming.slice(1) } }
    ]) {
      download.mockResolvedValueOnce(JSON.stringify(invalid));
      expect(await service.getRotation(true)).toMatchObject({ isStale: true, data: { current: { map: 'E-District' } } });
    }
    expect(await readFile(file, 'utf8')).toBe(saved);
  });

  it('keeps the last good snapshot after invalid JSON or network failure and never extends it', async () => {
    const { service, clock, download, file } = await setup();
    await service.getRotation();
    const saved = await readFile(file, 'utf8');
    download.mockResolvedValueOnce('<main>Unavailable</main>');
    const stale = await service.getRotation(true);
    expect(stale.isStale).toBe(true);
    expect(stale.error).toBeTruthy();
    expect(stale.data?.current.map).toBe('E-District');

    download.mockRejectedValue(new Error('offline'));
    clock.mockReturnValue(start + 13 * slot - 1);
    const last = await service.getRotation();
    expect(download).toHaveBeenCalledTimes(3);
    expect(last.isStale).toBe(true);
    expect(last.data?.upcoming).toEqual([]);
    expect(await readFile(file, 'utf8')).toBe(saved);

    clock.mockReturnValue(start + 13 * slot);
    const expired = await service.getRotation();
    expect(expired.data).toBeNull();
    expect(expired.error).toBeTruthy();
  });

  it('reports no data with an unreadable cache offline and lets a manual refresh recover', async () => {
    const { service, file, download } = await setup();
    await writeFile(file, '{"slots":');
    download.mockRejectedValueOnce(new Error('offline'));
    const failed = await service.getRotation();
    expect(failed.data).toBeNull();
    expect(failed.error).toBeTruthy();
    expect((await service.getRotation(true)).data?.current.map).toBe('E-District');
    expect(download).toHaveBeenCalledTimes(2);
  });
});
