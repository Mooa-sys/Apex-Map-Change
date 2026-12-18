import { afterEach, describe, expect, it, vi } from 'vitest';
import { RANKED_URL } from '../src/shared/rankedSchedule';
import { STATS_URL } from '../src/shared/rankedStats';
import { publishGitCodeFile } from '../workers/tracker-proxy/src/gitcode';
import worker from '../workers/tracker-proxy/src/index';
import { STATS_CRON } from '../workers/tracker-proxy/src/rankedStats';

const repo = 'sample/apex-data';
const token = 'dummy-test-token';
const base = `https://api.gitcode.com/api/v5/repos/${repo}/contents/`;
const sha = 'a'.repeat(40);
const committed = () => Response.json({ commit: { sha: 'b'.repeat(40) } });
const missing = () => new Response(null, { status: 404 });
const mapsCron = '0 1 * * *';
const now = Date.UTC(2026, 11, 17, 1);
const mapPage = '<h1>Battle royale ranked map rotation</h1>' +
  ['Olympus', 'Storm Point'].map((map, i) => {
    const from = now / 1000 + i * 86400;
    return `<h3>${map}</h3><p><span data-tz="${from}"></span><span data-tz="${from + 86400}"></span></p>`;
  }).join('');
const split = '<option selected>Current split (Season 31 Split 1)</option>';
const updated = 'Updated 17 Dec 2026, 01:00 UTC';
const statsPage = split + `Rank distribution (Battle Royale)<span>${updated}, 800 ranked players</span>` +
  '<script id="pfpData">{"br":{"labels":["Master","Apex Predator"],"counts":[700,100]}}</script>';
const capPage = split + `Predator cap right now<span>${updated}</span>` +
  '<div class="pfp-card__plat"><span></span>PC</div><div class="pfp-card__val">16,000<small>RP</small></div>';

function setup() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const store = new Map<string, string>();
  const kv = {
    get: vi.fn(async (key: string) => JSON.parse(store.get(key) ?? 'null')),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); })
  };
  const git = vi.fn<typeof fetch>(async (_, init) => init?.method === 'GET' ? missing() : committed());
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).startsWith(base)) return git(url, init);
    if (url === RANKED_URL) return new Response(mapPage);
    if (url === STATS_URL) return new Response(statsPage);
    if (String(url).endsWith('/points-for-predator')) return new Response(capPage);
    return new Response('');
  }));
  const env = { RANKED_SCHEDULE: kv, GITCODE_REPO: repo, GITCODE_TOKEN: token };
  const run = (cron: string) => worker.scheduled({ cron, scheduledTime: now }, env);
  const read = (path: string) => worker.fetch(new Request('https://example.invalid' + path), env);
  return { git, kv, env, run, read };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('GitCode snapshots', () => {
  it.each([
    [mapsCron, 'ranked.json', '/api/ranked'],
    [STATS_CRON, 'stats.json', '/api/ranked-stats']
  ])('publishes the same UTF-8 JSON as the public API after KV write for %s', async (cron, file, path) => {
    const { kv, git, run, read } = setup();
    await run(cron);
    expect(kv.put.mock.invocationCallOrder[0]).toBeLessThan(git.mock.invocationCallOrder[0]);
    expect(kv.get.mock.calls.length).toBe(cron === mapsCron ? 0 : 1);
    const result = await read(path);
    expect(result.status).toBe(200);
    expect(git).toHaveBeenCalledTimes(2);
    for (const [url, init] of git.mock.calls) {
      expect(url).toBe(base + file);
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + token);
      expect(init?.redirect).toBe('manual');
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
    expect(git.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST']);
    const body = JSON.parse(String(git.mock.calls[1][1]?.body));
    expect(body).not.toHaveProperty('sha');
    const json = Buffer.from(body.content, 'base64').toString('utf8');
    expect(JSON.parse(json)).toEqual(await result.json());
    expect(json).not.toContain(token);
  });

  it('updates only the observed file version and skips an unchanged payload', async () => {
    const git = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ type: 'file', sha }))
      .mockResolvedValueOnce(committed());
    const publish = () => publishGitCodeFile(repo, token, 'ranked.json', { mapZh: '奥林匹斯' }, git);
    await publish();
    const write = git.mock.calls[1][1];
    expect(write?.method).toBe('PUT');
    const body = JSON.parse(String(write?.body));
    expect(body.sha).toBe(sha);
    git.mockResolvedValueOnce(Response.json({ type: 'file', sha, content: body.content + '\n' }));
    await publish();
    expect(git).toHaveBeenCalledTimes(3);
  });

  it('avoids unauthorized writes and does not treat a failed lookup as a missing file', async () => {
    const git = vi.fn<typeof fetch>();
    const publish = (target = repo) => publishGitCodeFile(target, token, 'stats.json', {}, git);
    await expect(publish('../other')).rejects.toThrow();
    expect(git).not.toHaveBeenCalled();
    for (const response of [Response.json({ error: token }), new Response(token, { status: 429 }),
      Response.redirect('https://other.invalid/login', 307),
      new Response('<html>Login</html>'), Response.json({ type: 'file', sha: 'invalid' })]) {
      git.mockResolvedValueOnce(response);
      await expect(publish()).rejects.toThrow(/GitCode/);
    }
    expect(git.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET', 'GET', 'GET', 'GET']);
    git.mockResolvedValueOnce(missing()).mockResolvedValueOnce(Response.json({ message: 'failure' }));
    await expect(publish()).rejects.toThrow(/did not confirm/);
  });

  it('isolates GitCode failures from KV and keeps transport details out of logs', async () => {
    const { git, run, read } = setup();
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    git.mockResolvedValueOnce(missing()).mockRejectedValueOnce(new Error(token));
    await run(mapsCron);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain(token);
    expect((await read('/api/ranked')).status).toBe(200);
    expect(git).toHaveBeenCalledTimes(2);
  });

  it('does not publish on an HTTP cache miss, a missing secret or a failed KV write', async () => {
    const { git, kv, env, run, read } = setup();
    expect((await read('/api/ranked')).status).toBe(200);
    kv.put.mockRejectedValueOnce(new Error('KV unavailable'));
    await expect(run(mapsCron)).rejects.toThrow('KV unavailable');
    env.GITCODE_TOKEN = '';
    await run(mapsCron);
    expect(git).not.toHaveBeenCalled();
  });
});
