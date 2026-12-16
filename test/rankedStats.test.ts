import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../workers/tracker-proxy/src/index';

function rankedStats(html: string) {
  const request = vi.fn(async () => new Response(html));
  vi.stubGlobal('fetch', request);
  return worker.fetch(new Request('https://example.invalid/ranked-stats'), {
    RANKED_SCHEDULE: { get: vi.fn(), put: vi.fn() }
  });
}

const cutoff = '<span>PRED CUTOFF</span> <strong class="num">16,000</strong>';
const predators = '<b class="num">30</b> Predators <abbr title="Live ladder">tracked</abbr>';
const masters = '<b class="num">0</b> Masters <abbr title="Ladder overflow">estimated</abbr>';

describe('ApexRanked public statistics fallback', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('uses the tracked count early in a split, including zero estimated Masters', async () => {
    const response = await rankedStats(cutoff + predators + masters);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      masterPlayers: 30, predatorPlayers: 30, predatorCutoffRp: 16000, source: 'apexranked.com'
    });
  });

  it('includes tracked Predators exactly once in Master-or-above counts', async () => {
    const response = await rankedStats(cutoff + predators.replace('30', '750') +
      '<span>Estimated Masters players <b class="num">2,341</b></span>');
    expect(await response.json()).toMatchObject({ masterPlayers: 3091, predatorPlayers: 750 });
  });

  it('rejects missing and malformed values without guessing a full ladder', async () => {
    for (const html of [
      cutoff + masters, predators + masters, cutoff + predators,
      cutoff + predators.replace('30', '751') + masters,
      cutoff.replace('16,000', '1,60') + predators + masters
    ]) {
      expect((await rankedStats(html)).status).toBe(502);
    }
  });
});
