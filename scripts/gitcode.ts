import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DEFAULT_RANKED_API_URL } from '../src/main/mapService';
import { gitCodeRawUrl, type GitCodeFile } from '../src/shared/gitcode';
import { validateRankedSlots } from '../src/shared/rankedSchedule';
import { rankedMapsResponse } from '../workers/tracker-proxy/src/rankedMaps';
import { rankedStatsResponse } from '../workers/tracker-proxy/src/rankedStats';

// All modes are read-only on the network. No GitCode token on the desktop.
async function main() {
  const [mode, repo = process.env.APEX_GITCODE_REPO] = process.argv.slice(2);
  if (mode !== 'prepare' && mode !== 'check' && mode !== 'bundle') throw new Error('请选择 prepare、check 或 bundle。');
  const output = resolve(mode === 'bundle' ? 'out/main/snapshots' : 'release/gitcode');
  function read(file: GitCodeFile, path: string) {
    const url = mode === 'check' ? gitCodeRawUrl(file, repo) : new URL(path, DEFAULT_RANKED_API_URL).href;
    if (!url) throw new Error('请指定公开仓库，例如 npm run gitcode:check -- 用户名/apex-map-data');
    // curl honors HTTPS_PROXY even on Node versions without built-in proxy support.
    const result = execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', [
      '--disable', '--silent', '--show-error', '--max-time', '12', '--header', 'Accept: application/json',
      '--write-out', '%{http_code}', url
    ], { encoding: 'utf8', windowsHide: true });
    const status = result.slice(-3);
    if (status !== '200') throw new Error(`${file} HTTP ${status}  ${url}`);
    const body = JSON.parse(result.slice(0, -3));
    if (typeof body?.isStale !== 'boolean') throw new Error(`${file} 格式无效。`);
    return body;
  }
  const ranked = read('ranked.json', '/api/ranked');
  const stats = read('stats.json', '/api/ranked-stats');
  const now = Date.now();
  const { current, upcoming, fetchedAt } = ranked.data ?? {};
  const fetched = Date.parse(fetchedAt);
  if (!Array.isArray(upcoming) || !Number.isFinite(fetched) || fetched > now + 60_000 || ranked.error !== null) {
    throw new Error('ranked.json 日程或时间戳无效。');
  }
  const slots = validateRankedSlots([current, ...upcoming], now);
  const maps = rankedMapsResponse({ slots, fetchedAt }, now);
  const distribution = rankedStatsResponse(stats, now);
  if (!maps?.data || !distribution) throw new Error('日程或赛季数据无效或已过期。');
  console.log(`ranked.json  ${maps.data.current.mapZh}  ${fetchedAt}`);
  console.log(`stats.json   S${distribution.season} 第 ${distribution.split} 赛段  ${distribution.fetchedAt}`);
  if (ranked.isStale || maps.isStale || stats.isStale || distribution.isStale) {
    throw new Error('数据已超过预计更新时间，请检查定时任务或稍后重试。');
  }
  if (mode === 'check') {
    console.log('GitCode 两个文件均可匿名读取，内容校验通过。');
    return;
  }
  await mkdir(output, { recursive: true });
  for (const [name, data] of [['ranked.json', ranked], ['stats.json', stats]] as const) {
    await writeFile(resolve(output, name), JSON.stringify(data, null, 2) + '\n');
  }
  console.log(`已校验并保存公开快照到 ${output}，未上传。`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
