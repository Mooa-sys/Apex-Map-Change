import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRankedStatsService } from '../src/main/rankedStats';
import { cnbRawUrl } from '../src/shared/cnb';

const stats = {
  masterPlayers: 123, predatorPlayers: 290, totalPlayers: 732_356, predatorCutoffRp: 16_000,
  fetchedAt: '2026-05-15T08:10:00.000Z', updatedAt: '2026-05-15T08:00:00.000Z',
  source: 'apexlegendsstatus.com', season: 29, split: 2
};
const payload = { ...stats, isStale: false };
const now = Date.parse(stats.fetchedAt);

describe('ranked stats mirrors', () => {
  beforeEach(() => {
    vi.stubEnv('APEX_CNB_REPO', '');
    vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it('builds only public CNB main branch URLs from a repository path or link', () => {
    expect(cnbRawUrl('ranked.json', ' https://cnb.cool/team/group/maps.git/ ')).toBe(
      'https://cnb.cool/team/group/maps/-/git/raw/main/ranked.json');
    for (const path of ['off', '', 'team/../maps', 'team/maps?secret=x', 'https://token@cnb.cool/u/r',
      'team/maps/-/git/raw/main/ranked.json', 'https://cnb.cool.example.org/u/r']) {
      expect(cnbRawUrl('stats.json', path)).toBeUndefined();
    }
  });

  it('accepts valid plain-text CNB JSON without a third request', async () => {
    vi.stubEnv('APEX_CNB_REPO', 'https://cnb.cool/example/maps');
    const request = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'text/plain' } }));
    expect(await createRankedStatsService(request, () => now)()).toEqual({ data: stats, isStale: false });
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith('https://cnb.cool/example/maps/-/git/raw/main/stats.json',
      expect.objectContaining({ credentials: 'omit', redirect: 'error' }));
  });

  it('checks GitCode during the CNB publication delay and retains usable stats if GitCode is limited', async () => {
    vi.stubEnv('APEX_CNB_REPO', 'team/maps');
    const clock = () => Date.parse('2026-05-15T12:12:00.000Z');
    const newer = { ...stats, fetchedAt: '2026-05-15T12:10:00.000Z', updatedAt: '2026-05-15T12:00:00.000Z' };
    for (const limited of [false, true]) {
      const request = vi.fn<typeof fetch>()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(Response.json(payload))
        .mockResolvedValueOnce(limited ? new Response(null, { status: 429 }) : Response.json({ ...newer, isStale: false }));
      expect(await createRankedStatsService(request, clock)()).toEqual({ data: limited ? stats : newer, isStale: limited });
      expect(request).toHaveBeenCalledTimes(3);
    }
  });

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
