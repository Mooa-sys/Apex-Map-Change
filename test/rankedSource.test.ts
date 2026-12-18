import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRankedStatsService } from '../src/main/rankedStats';

const stats = {
  masterPlayers: 123, predatorPlayers: 290, totalPlayers: 732_356, predatorCutoffRp: 16_000,
  fetchedAt: '2026-05-15T08:10:00.000Z', updatedAt: '2026-05-15T08:00:00.000Z',
  source: 'apexlegendsstatus.com', season: 29, split: 2
};
const payload = { ...stats, isStale: false };
const now = Date.parse(stats.fetchedAt);

describe('GitCode ranked stats mirror', () => {
  beforeEach(() => { vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data'); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('uses the public snapshot after an HTTP failure and shares it with pending and cached reads', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json(payload));
    const getStats = createRankedStatsService(request, () => now);
    const first = getStats();
    expect(getStats(true)).toBe(first);
    expect(await first).toEqual({ data: stats, isStale: false });
    expect(await getStats()).toEqual({ data: stats, isStale: false });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith('https://api.gitcode.com/api/v5/repos/owner/apex-data/raw/stats.json',
      expect.objectContaining({ credentials: 'omit', redirect: 'error', cache: 'no-store', signal: expect.any(AbortSignal) }));
  });

  it('rejects an invalid primary and an older or invalid mirror without discarding good cached stats', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(payload));
    const getStats = createRankedStatsService(request, () => now);
    expect((await getStats()).isStale).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    for (const bad of [
      { ...payload, fetchedAt: '2026-05-15T08:05:00.000Z' },
      { ...payload, updatedAt: '2026-05-15T07:00:00.000Z' },
      { ...payload, masterPlayers: -1 }
    ]) {
      request.mockResolvedValueOnce(new Response('<html>unavailable</html>')).mockResolvedValueOnce(Response.json(bad));
      expect(await getStats(true)).toEqual({ data: stats, isStale: true });
    }
    expect(request).toHaveBeenCalledTimes(7);
  });

  it('derives freshness from both timestamps and discards expired stats regardless of the stored flag', async () => {
    const request = vi.fn<typeof fetch>(async url =>
      String(url).startsWith('https://api.gitcode.com/') ? Response.json(payload) : Response.json({ data: null }));
    let clock = Date.parse('2026-05-15T12:12:00.000Z');
    const getStats = createRankedStatsService(request, () => clock);
    expect(await getStats()).toEqual({ data: stats, isStale: true });
    clock = Date.parse('2026-05-16T08:00:00.000Z');
    expect(await getStats()).toEqual({ data: null, isStale: false });
    request.mockResolvedValueOnce(new Response(null, { status: 502 })).mockResolvedValueOnce(
      Response.json({ ...payload, updatedAt: '2026-05-15T00:10:00.000Z' })
    );
    expect((await createRankedStatsService(request, () => now)()).isStale).toBe(true);
  });

  it('makes no mirror requests if the repository is disabled', async () => {
    vi.stubEnv('APEX_GITCODE_REPO', '');
    const request = vi.fn<typeof fetch>().mockRejectedValue(new Error('offline'));
    expect((await createRankedStatsService(request, () => now)()).data).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
