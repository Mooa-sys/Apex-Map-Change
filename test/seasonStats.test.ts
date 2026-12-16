import { describe, expect, it, vi } from 'vitest';
import { createRankedStatsService } from '../src/main/rankedStats';

const stats = {
  masterPlayers: 30, predatorPlayers: 30, predatorCutoffRp: 16_000, fetchedAt: '2026-05-15T08:09:00.000Z'
};
const now = Date.parse(stats.fetchedAt);

describe('season stats', () => {
  it('only calls the Cloudflare stats endpoint on demand and shares pending requests', async () => {
    const request = vi.fn(async () => Response.json(stats));
    const getStats = createRankedStatsService(request, () => now);
    expect(request).not.toHaveBeenCalled();
    const first = getStats();
    expect(getStats(true)).toBe(first);
    expect(await first).toEqual({ data: stats, isStale: false });
    expect(request).toHaveBeenCalledWith('https://apex-tracker-proxy.mmfan404.workers.dev/ranked-stats',
      expect.objectContaining({ signal: expect.any(AbortSignal), credentials: 'omit', redirect: 'error' }));
    await getStats();
    expect(request).toHaveBeenCalledTimes(1);
    await getStats(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('marks the last successful result stale after failure and eventually discards it', async () => {
    let clock = now;
    const request = vi.fn(async () => new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json(stats));
    const getStats = createRankedStatsService(request, () => clock);
    await getStats();
    clock += 5 * 60_000;
    expect(await getStats()).toEqual({ data: stats, isStale: true });
    clock += 25 * 60_000;
    expect(await getStats()).toEqual({ data: null, isStale: false });
  });

  it('rejects malformed stats without inventing values', async () => {
    for (const bad of [
      { masterPlayers: 29 }, { masterPlayers: '30' }, { masterPlayers: 900, predatorPlayers: 751 },
      { predatorPlayers: -1 }, { predatorCutoffRp: 0 }, { predatorCutoffRp: 2.5 },
      { fetchedAt: 'invalid' }, { fetchedAt: new Date(now + 120_000).toISOString() }
    ]) {
      const getStats = createRankedStatsService(async () => Response.json({ ...stats, ...bad }), () => now);
      expect((await getStats()).data).toBeNull();
    }
  });
});
