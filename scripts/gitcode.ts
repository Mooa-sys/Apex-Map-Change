import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DEFAULT_RANKED_API_URL } from '../src/main/mapService';
import { gitCodeRawUrl, type GitCodeFile } from '../src/shared/gitcode';
import { cnbRawUrl } from '../src/shared/cnb';
import { validateRankedSlots } from '../src/shared/rankedSchedule';
import { rankedMapsResponse } from '../workers/tracker-proxy/src/rankedMaps';
import { rankedStatsResponse } from '../workers/tracker-proxy/src/rankedStats';

// All modes are read-only on the network. No GitCode token on the desktop.
async function main() {
  const [mode, repo] = process.argv.slice(2);
  if (mode !== 'prepare' && mode !== 'check' && mode !== 'cnb') throw new Error('请选择 prepare、check 或 cnb。');
  function read(file: GitCodeFile, path: string) {
    const url = mode === 'prepare' ? new URL(path, DEFAULT_RANKED_API_URL).href
      : mode === 'cnb' ? cnbRawUrl(file, repo ?? process.env.APEX_CNB_REPO)
      : gitCodeRawUrl(file, repo ?? process.env.APEX_GITCODE_REPO);
    if (!url) throw new Error(`请指定公开仓库，例如 npm run ${mode === 'cnb' ? 'cnb' : 'gitcode'}:check -- 组织名/apex-map-data`);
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
  if (mode !== 'prepare') {
    console.log(`${mode === 'cnb' ? 'CNB' : 'GitCode'} 两个文件均可匿名读取，内容校验通过。`);
    return;
  }
  const output = resolve('release/gitcode');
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
