import { afterEach, describe, expect, it, vi } from 'vitest';
import { RANKED_URL } from '../src/shared/rankedSchedule';
import { STATS_URL } from '../src/shared/rankedStats';
import { publishGitCodeFile } from '../workers/tracker-proxy/src/gitcode';
import { queueCnbFile } from '../workers/tracker-proxy/src/cnb';
import worker from '../workers/tracker-proxy/src/index';
import { STATS_CRON } from '../workers/tracker-proxy/src/rankedStats';

const repo = 'sample/apex-data';
const token = 'dummy-test-token';
const base = `https://api.gitcode.com/api/v5/repos/${repo}/contents/`;
const cnbToken = 'dummy-cnb-trigger-token';
const trigger = `https://api.cnb.cool/${repo}/-/build/start`;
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
  const cnb = vi.fn<typeof fetch>(async () => Response.json({ success: true, sn: 'cnb-123-test' }));
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).startsWith(base)) return git(url, init);
    if (String(url).startsWith('https://api.cnb.cool/')) return cnb(url, init);
    if (url === RANKED_URL) return new Response(mapPage);
    if (url === STATS_URL) return new Response(statsPage);
    if (String(url).endsWith('/points-for-predator')) return new Response(capPage);
    return new Response('');
  }));
  const env = {
    RANKED_SCHEDULE: kv, GITCODE_REPO: repo, GITCODE_TOKEN: token,
    CNB_REPO: repo, CNB_TRIGGER_TOKEN: cnbToken
  };
  const run = (cron: string) => worker.scheduled({ cron, scheduledTime: now }, env);
  const read = (path: string) => worker.fetch(new Request('https://example.invalid' + path), env);
  return { git, cnb, kv, env, run, read };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('GitCode and CNB snapshots', () => {
  it.each([
    [mapsCron, 'ranked.json', '/api/ranked'],
    [STATS_CRON, 'stats.json', '/api/ranked-stats']
  ])('publishes the same UTF-8 JSON as the public API after KV write for %s', async (cron, file, path) => {
    const { kv, git, cnb, run, read } = setup();
    await run(cron);
    expect(kv.put.mock.invocationCallOrder[0]).toBeLessThan(git.mock.invocationCallOrder[0]);
    expect(kv.put.mock.invocationCallOrder[0]).toBeLessThan(cnb.mock.invocationCallOrder[0]);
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
    expect(json).not.toContain(cnbToken);

    expect(cnb).toHaveBeenCalledOnce();
    const [url, init] = cnb.mock.calls[0];
    expect(url).toBe(trigger);
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + cnbToken);
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', signal: expect.any(AbortSignal) });
    expect(JSON.parse(String(init?.body))).toEqual({
      branch: 'main', event: 'api_trigger_apex', sync: 'false',
      env: { APEX_FILE: file, APEX_CONTENT_B64: body.content }
    });
  });

  it('allows either mirror to be configured independently', async () => {
    const { git, cnb, env, run } = setup();
    env.GITCODE_TOKEN = '';
    await run(mapsCron);
    expect(cnb).toHaveBeenCalledOnce();
    expect(git).not.toHaveBeenCalled();
    env.GITCODE_TOKEN = token;
    env.CNB_TRIGGER_TOKEN = '';
    await run(STATS_CRON);
    expect(git).toHaveBeenCalledTimes(2);
    expect(cnb).toHaveBeenCalledOnce();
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

  it('rejects unsafe CNB targets, redirects, invalid acknowledgements and oversized data', async () => {
    const request = vi.fn<typeof fetch>();
    const publish = (target = repo, data = {}) => queueCnbFile(target, cnbToken, 'stats.json', data, request);
    await expect(publish('https://untrusted.invalid/project')).rejects.toThrow(/CNB/);
    await expect(publish(repo, { data: 'x'.repeat(100_000) })).rejects.toThrow(/too large/);
    expect(request).not.toHaveBeenCalled();
    for (const response of [Response.redirect('https://untrusted.invalid', 307), new Response('invalid JSON'),
      Response.json({ success: true }), Response.json({ success: true, sn: cnbToken })]) {
      request.mockResolvedValueOnce(response);
      await expect(publish()).rejects.toThrow(/CNB/);
    }
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('isolates GitCode failures from CNB and KV and keeps transport details out of logs', async () => {
    const { git, cnb, run, read } = setup();
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    git.mockResolvedValueOnce(missing()).mockRejectedValueOnce(new Error(token));
    await run(mapsCron);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain(token);
    expect((await read('/api/ranked')).status).toBe(200);
    expect(git).toHaveBeenCalledTimes(2);
    expect(cnb).toHaveBeenCalledOnce();
  });

  it('isolates CNB rejections from GitCode and KV and keeps secrets out of logs', async () => {
    const { git, cnb, run, read } = setup();
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    cnb.mockResolvedValueOnce(Response.json({ success: false, message: cnbToken }))
      .mockRejectedValueOnce(new Error(cnbToken));
    await run(mapsCron);
    await run(STATS_CRON);
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toContain(cnbToken);
    expect(git.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST', 'GET', 'POST']);
    expect((await read('/api/ranked-stats')).status).toBe(200);
  });

  it('does not publish on an HTTP cache miss, a missing secret or a failed KV write', async () => {
    const { git, cnb, kv, env, run, read } = setup();
    expect((await read('/api/ranked')).status).toBe(200);
    kv.put.mockRejectedValueOnce(new Error('KV unavailable'));
    await expect(run(mapsCron)).rejects.toThrow('KV unavailable');
    env.GITCODE_TOKEN = '';
    env.CNB_TRIGGER_TOKEN = '';
    await run(mapsCron);
    expect(git).not.toHaveBeenCalled();
    expect(cnb).not.toHaveBeenCalled();
  });
});
