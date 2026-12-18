import { DEFAULT_GITCODE_REPO, type GitCodeFile } from '../../../src/shared/gitcode';
import { DEFAULT_CNB_REPO } from '../../../src/shared/cnb';
import { CnbError, queueCnbFile } from './cnb';
import { GitCodeError, publishGitCodeFile } from './gitcode';
import { getRankedMaps, rankedMapsResponse, updateRankedMaps, type ScheduleStorage } from './rankedMaps';
import { rankedStatsResponse, readRankedStats, STATS_CRON, updateRankedStats } from './rankedStats';

export interface Env {
  TRACKER_GG_API_KEY?: string;
  CNB_REPO?: string;
  CNB_TRIGGER_TOKEN?: string;
  GITCODE_REPO?: string;
  GITCODE_TOKEN?: string;
  RANKED_SCHEDULE: ScheduleStorage;
}

async function mirrorSnapshot(env: Env, file: GitCodeFile, snapshot: () => unknown) {
  if (!env.CNB_TRIGGER_TOKEN && !env.GITCODE_TOKEN) return;
  const payload = snapshot();
  if (!payload) return;
  // Wait for both independent requests, even when one mirror is unavailable.
  await Promise.all([
    env.CNB_TRIGGER_TOKEN && queueCnbFile(env.CNB_REPO ?? DEFAULT_CNB_REPO, env.CNB_TRIGGER_TOKEN, file, payload)
      .then(sn => console.log('CNB build queued for', file, sn))
      .catch(error => console.warn('CNB mirror failed for', file,
        error instanceof CnbError ? error.message : 'unexpected error')),
    env.GITCODE_TOKEN && publishGitCodeFile(env.GITCODE_REPO ?? DEFAULT_GITCODE_REPO, env.GITCODE_TOKEN, file, payload)
      .catch(error => console.warn('GitCode mirror failed for', file,
        error instanceof GitCodeError ? error.message : 'unexpected error'))
  ]);
}

const TRACKER_PREDATOR_INSIGHTS_URL =
  'https://api.tracker.gg/api/v1/apex/insights/predator-insights?mode=1&platformSlug=origin';
const TRACKER_DISTRIBUTION_URL =
  'https://api.tracker.gg/api/v1/apex/insights/distribution?platform=origin&field=RankScore';
const APEX_RANKED_HOME_URL = 'https://apexranked.com/';
const PC_PREDATOR_SLOTS = 750;
const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, OPTIONS',
  'access-control-allow-headers': 'content-type'
} as const;

function json(data: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status: init?.status ?? 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=300',
      ...CORS_HEADERS,
      ...init?.headers
    }
  });
}

function parseFormattedNumber(value: string): number {
  return Number(value.replace(/,/g, ''));
}

function extractFirstMatch(html: string, patterns: RegExp[], fieldName: string): string {
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    const value = match?.[1]?.trim();
    if (value) {
      return value;
    }
  }

  throw new Error(`Failed to parse ${fieldName} from apexranked.com.`);
}

async function fetchHtml(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
    }
  });

  if (!response.ok) {
    throw new Error(`Apex Ranked request failed with status ${response.status} for ${url}.`);
  }

  return response.text();
}

async function fetchApexRankedStats(): Promise<{
  masterPlayers: number;
  predatorPlayers: number;
  predatorCutoffRp: number;
  fetchedAt: string;
  source: string;
}> {
  const homeHtml = (await fetchHtml(APEX_RANKED_HOME_URL))
    .replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  function field(label: string, ...patterns: RegExp[]): number {
    const text = extractFirstMatch(homeHtml, patterns, label);
    const value = parseFormattedNumber(text);
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text) || !Number.isSafeInteger(value)) {
      throw new Error(`Invalid ${label} from apexranked.com.`);
    }
    return value;
  }

  const predatorPlayers = field(
    'tracked predators',
    /<b\b[^>]*>\s*([\d,]+)\s*<\/b>\s*Predators\s*<abbr\b[^>]*>\s*tracked\s*<\/abbr>/i
  );
  const estimatedMasterPlayers = field(
    'estimated masters players',
    /<b\b[^>]*>\s*([\d,]+)\s*<\/b>\s*Masters\s*<abbr\b[^>]*>\s*estimated\s*<\/abbr>/i,
    /Estimated Masters players\s*(?:<\/span>\s*)?<(?:b|strong)\b[^>]*>\s*([\d,]+)\s*<\/(?:b|strong)>/i
  );
  const predatorCutoffRp = field(
    'predator cutoff',
    /<span\b[^>]*>\s*Pred cutoff\s*<\/span>\s*<strong\b[^>]*>\s*([\d,]+)\s*<\/strong>/i
  );
  if (predatorPlayers > PC_PREDATOR_SLOTS || predatorCutoffRp <= 0) {
    throw new Error('Invalid Predator ladder data from apexranked.com.');
  }

  return {
    // Match the primary API's Master-or-above count, even when the ladder is not full.
    masterPlayers: estimatedMasterPlayers + predatorPlayers,
    predatorPlayers,
    predatorCutoffRp,
    fetchedAt: new Date().toISOString(),
    source: 'apexranked.com'
  };
}

async function fetchRankedStats(env: Env): Promise<{
  masterPlayers: number;
  predatorPlayers: number;
  predatorCutoffRp: number;
  fetchedAt: string;
  source: string;
}> {
  if (!env.TRACKER_GG_API_KEY) {
    return fetchApexRankedStats();
  }

  const commonHeaders = {
    'TRN-Api-Key': env.TRACKER_GG_API_KEY,
    accept: 'application/json, text/plain, */*',
    'accept-language': 'en-US,en;q=0.9',
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
    origin: 'https://apex.tracker.gg',
    referer: 'https://apex.tracker.gg/'
  };

  const [predatorResponse, distributionResponse] = await Promise.all([
    fetch(TRACKER_PREDATOR_INSIGHTS_URL, { headers: commonHeaders }),
    fetch(TRACKER_DISTRIBUTION_URL, { headers: commonHeaders })
  ]);

  if (!predatorResponse.ok) {
    throw new Error(`Tracker predator insights failed with status ${predatorResponse.status}.`);
  }

  if (!distributionResponse.ok) {
    throw new Error(`Tracker distribution failed with status ${distributionResponse.status}.`);
  }

  const predatorJson = (await predatorResponse.json()) as {
    data?: {
      rankScoreNeeded?: number;
      masterOrAboveCount?: number;
    };
  };
  const distributionJson = (await distributionResponse.json()) as {
    data?: Array<{
      tier?: string;
      count?: number;
    }>;
  };

  const masterPlayers = predatorJson.data?.masterOrAboveCount;
  const predatorCutoffRp = predatorJson.data?.rankScoreNeeded;
  const predatorPlayers = distributionJson.data?.find((item) => item.tier === 'Predator')?.count;

  if (
    typeof masterPlayers !== 'number' ||
    typeof predatorCutoffRp !== 'number' ||
    typeof predatorPlayers !== 'number'
  ) {
    throw new Error('Tracker insights response is missing required ranked stats fields.');
  }

  return {
    masterPlayers,
    predatorPlayers,
    predatorCutoffRp,
    fetchedAt: new Date().toISOString(),
    source: 'tracker.gg'
  };
}

async function fetchRankedStatsWithFallback(env: Env): Promise<{
  masterPlayers: number;
  predatorPlayers: number;
  predatorCutoffRp: number;
  fetchedAt: string;
  source: string;
}> {
  try {
    return await fetchRankedStats(env);
  } catch (trackerError) {
    try {
      return await fetchApexRankedStats();
    } catch (fallbackError) {
      const trackerMessage =
        trackerError instanceof Error ? trackerError.message : 'Unknown tracker.gg error.';
      const fallbackMessage =
        fallbackError instanceof Error ? fallbackError.message : 'Unknown apexranked.com error.';

      throw new Error(
        `tracker.gg failed: ${trackerMessage}; apexranked.com fallback failed: ${fallbackMessage}`
      );
    }
  }
}

export default {
  async scheduled(event: { cron: string; scheduledTime: number }, env: Env): Promise<void> {
    // Publish the newly validated result directly. A KV read after put can still return older data.
    if (event.cron === STATS_CRON) {
      const stats = await updateRankedStats(env.RANKED_SCHEDULE);
      await mirrorSnapshot(env, 'stats.json', () => rankedStatsResponse(stats));
    } else if (event.cron === '0 1 * * *') {
      const maps = await updateRankedMaps(env.RANKED_SCHEDULE);
      await mirrorSnapshot(env, 'ranked.json', () => rankedMapsResponse(maps));
    }
  },

  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS
      });
    }

    if (url.pathname === '/api/ranked') {
      const headers = { 'cache-control': 'no-store' };
      if (request.method !== 'GET') {
        return json({ error: 'method-not-allowed' }, {
          status: 405, headers: { ...headers, allow: 'GET, OPTIONS' }
        });
      }
      const result = await getRankedMaps(env.RANKED_SCHEDULE);
      return json(result, { status: result.data ? 200 : 503, headers });
    }

    if (url.pathname === '/api/ranked-stats') {
      const headers = { 'cache-control': 'no-store' };
      if (request.method !== 'GET') {
        return json({ error: 'method-not-allowed' }, { status: 405, headers: { ...headers, allow: 'GET, OPTIONS' } });
      }
      try {
        const stats = await readRankedStats(env.RANKED_SCHEDULE);
        if (stats) return json(stats, { headers });
      } catch (error) {
        console.error('Ranked distribution unavailable', error);
      }
      return json({ error: 'ranked-stats-unavailable' }, { status: 503, headers });
    }

    // v3.0.0 requires PC-only Master+ counts and rejects snapshots older than 30 minutes.
    // Never present the cross-platform ALS sample under that contract.
    if (url.pathname === '/ranked-stats') {
      try {
        const data = await fetchRankedStatsWithFallback(env);
        return json(data);
      } catch (error) {
        return json(
          {
            error: error instanceof Error ? error.message : 'Unknown Worker error.'
          },
          { status: 502 }
        );
      }
    }

    if (url.pathname === '/health') {
      return json({
        ok: true,
        service: 'apex-tracker-proxy'
      });
    }

    return json(
      {
        message: 'Available endpoints: /api/ranked, /api/ranked-stats, /ranked-stats, /health'
      },
      { status: 404 }
    );
  }
};
