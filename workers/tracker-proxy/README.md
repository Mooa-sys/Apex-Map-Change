# Apex 排位接口

`apex-tracker-proxy` 提供地图日程、赛季统计及健康检查。客户端只需要公开的 HTTPS 地址。

## 线上接口

| 路径 | 说明 |
| --- | --- |
| `GET /api/ranked` | 当前排位地图和已发布的后续时段，支持跨域读取 |
| `GET /health` | Worker 的服务名和运行状态 |
| `GET /api/ranked-stats` | v3.0.1 起使用。ALS 分布样本中独立的大师、猎杀者人数及 PC 猎杀线，v3.0.2 增加下一赛季预计开启时间 |
| `GET /ranked-stats` | 兼容 v3.0.0 的 PC 大师及以上总数、猎杀人数和最低分 |

```js
const response = await fetch('https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked')
const { data, isStale, error } = await response.json()
if (!response.ok || !data) throw new Error(error || '地图日程暂不可用')
console.log(data.current.mapZh, new Date(data.current.endMs), data.upcoming, isStale)
```

地图数据包含 `data.current`、`data.upcoming` 和 ISO 格式的 `data.fetchedAt`。每轮包含 `map`、`mapZh`、`startMs`、`endMs` 及北京时间 `start` 和 `end`。区间为 `[startMs, endMs)`，客户端可按设备时区显示。

`wrangler.jsonc` 中的 `0 1 * * *` 每天在 UTC 01:00（北京时间 09:00）触发。Worker 从 [Apex Legends Status](https://apexlegendsstatus.com/current-map/battle_royale/ranked) 读取排位日程，用项目根目录下的 `src/shared` 代码校验后写入 KV 绑定 `RANKED_SCHEDULE`。部署构建需要仓库中的共享文件。

首次请求没有可用日程时会自动抓取。正常请求只读取 KV。更新失败时保留上一份有效日程，北京时间 09:02 后仍未更新会返回 `isStale: true`。无可用日程且抓取失败时返回 HTTP 503 和 `data: null`。普通请求无法强制刷新上游。

## 赛季分布

Worker 的 `10 */4 * * *` 定时任务每四小时访问 [Apex Legends Status 排位分布](https://apexlegendsstatus.com/game-stats/ranked-distribution)，北京时间为 00:10、04:10、08:10、12:10、16:10 和 20:10。它只读取当前赛段 Battle Royale 图表中的两档人数，并从同站的[猎杀线](https://apexlegendsstatus.com/points-for-predator)页面读取同一赛段 PC 的即时门槛。

- `masterPlayers` 和 `predatorPlayers` 分别是 Master 和 Apex Predator 人数，各自除以 `totalPlayers` 即可计算占比。样本来自 ALS 本赛段活跃排位玩家，未按 PC 过滤。仅 `predatorCutoffRp` 表示 PC 数据，分数页暂不可用时该字段为 `null`。
- `season` 和 `split` 表示赛季和赛段。`updatedAt` 记录网页的分布更新时间，`fetchedAt` 记录 Worker 实际抓取时间，均为 UTC。
- `nextSeasonStartsAt` 来自 [ALS 倒计时](https://apexlegendsstatus.com/new-season-countdown)，只接受下一赛季第 1 赛段的预计开启时间（ISO UTC）。当前处于第二赛段时，若 [ApexRanked](https://apexranked.com/apex-ranked-reset) 给出了同一赛季、同一赛段的下一次重置时间，Worker 会核对两个时间点。来源冲突、目标无效、已到期或主页面无法读取时返回 `null`。客户端根据本地时钟计算剩余时间，切换赛段不会触发新赛季倒计时。
- 快照存入 `RANKED_SCHEDULE` 下单独的 `battle-royale-distribution:v1` 键。读取和刷新只查 KV。分布页失败或数据倒退时保留上一份快照。超过下一次计划抓取时间两分钟仍未更新、或源数据已有八小时时，响应标记 `isStale: true`。首次部署尚无快照或数据满 24 小时会返回 503。

## 发布

Windows 下从仓库根目录执行 `npm run deploy:cloudflare`。脚本在需要时安装依赖并引导登录，检查目标 Worker 的部署记录，再发布并验证。Wrangler 首次部署时自动创建 KV 命名空间，后续发布沿用该绑定。配置中保留已有变量，定时任务按 `wrangler.jsonc` 发布。

新版赛季统计和地图日程都无需密钥。仅旧版兼容接口 `/ranked-stats` 可选用 Worker Secret `TRACKER_GG_API_KEY`。没有该密钥或 Tracker.gg 暂不可用时，旧接口读取 apexranked.com。不要将真实密钥写入源码或客户端。

## 腾讯云 CNB 备用源

Worker 在定时任务写入 KV 后，并行推送同一份公开数据到已配置的两个备用源。地图每天北京时间 09:00 更新，赛季每四小时的第 10 分钟更新。普通客户端请求不会触发推送。两个令牌可分别配置，任一仓库写入失败时，另一边仍会执行。

1. 在[公开数据仓库](https://cnb.cool/apex-map-data/apex-map-data)的 `main` 分支根目录放置 [`.cnb.yml`](../../scripts/cnb/.cnb.yml)。迁移时可先把 `api_trigger_apex` 加到原 `main` 下，验证主动推送成功后再移除旧的定时拉取任务。
2. 从右上角头像进入[个人设置 → 访问令牌](https://cnb.cool/profile/token)，创建个人访问令牌，使用范围限制为该仓库，选择 `repo-cnb-trigger:rw`（触发器读写）。仓库设置下的[部署令牌](https://docs.cnb.cool/zh/guide/deploy-key.html)只有读取权限，用它触发构建会返回 HTTP 403。将个人令牌仅保存到 Cloudflare。不要把令牌写入仓库、客户端或构建参数。
3. 在已登录 Wrangler 的 Worker 目录执行以下命令。等待提示后再粘贴令牌。使用其他仓库时，Worker 可设置 `CNB_REPO` 为 `组织/仓库`，桌面端默认路径在 [共享配置](../../src/shared/cnb.ts) 中。

```powershell
& '.\node_modules\.bin\wrangler.cmd' secret put CNB_TRIGGER_TOKEN --name apex-tracker-proxy
```

部署 Worker 后，[StartBuild](https://api.cnb.cool/#/operations/StartBuild) 请求通过 `APEX_FILE` 和 `APEX_CONTENT_B64` 传递文件名和 Base64 编码的 UTF-8 JSON。CNB 只接收 `ranked.json` 或 `stats.json`，校验时效、内容和版本后用[流水线临时凭据](https://docs.cnb.cool/zh/build/build-in-env.html)提交有变化的文件。两个仓库互不拉取。

Worker 日志中的 `CNB build queued` 只表示请求已受理。请在 [CNB 构建记录](https://cnb.cool/apex-map-data/apex-map-data/-/build/logs) 查看同一构建号的结果，再从项目根目录运行 `npm run cnb:check` 核对公开文件的时间。若触发或构建失败，旧文件保留到下次成功更新。移除 `CNB_TRIGGER_TOKEN` 可单独停用 CNB 推送。

## GitCode 备用源

该功能可选。桌面端仅在 Cloudflare 请求失败或响应无效时尝试备用源。Worker 在定时更新 KV 成功后，将日程写入 `ranked.json`，每四小时将赛季统计写入 `stats.json`。两份文件分别匹配 `/api/ranked` 和 `/api/ranked-stats` 的响应结构。日程内的 `current` 表示写入时的地图，客户端会用所有时段的时间戳重新计算。

当前备用仓库为 [MooAisme/apex-map-data](https://gitcode.com/MooAisme/apex-map-data)。在项目根目录运行 `npm run gitcode:check` 即可匿名验证[地图](https://api.gitcode.com/api/v5/repos/MooAisme/apex-map-data/raw/ranked.json)和[赛季](https://api.gitcode.com/api/v5/repos/MooAisme/apex-map-data/raw/stats.json)两份数据，无需令牌。

### 使用自己的仓库

1. 登录 [GitCode](https://gitcode.com/)，按[新建项目说明](https://docs.gitcode.com/docs/start/quick/)创建**公开代码仓**，建议使用 `apex-map-data`，勾选初始化 README，保留默认分支。只放公开数据，勿上传应用源码、配置文件或令牌。
2. 在能访问现有 Worker 的网络下，从项目根目录运行 `npm run gitcode:prepare`。命令校验两份线上数据，将文件写入 `release/gitcode/`，不会上传。也可跳过手动上传，等待下方的定时任务分别首次发布。
3. 在 GitCode 网页将两个 JSON 文件上传到默认分支**根目录**，提交后运行以下命令。用地址栏中的实际仓库路径替换示例中的 `your-name/apex-map-data`。

```powershell
npm run gitcode:check -- your-name/apex-map-data
$env:APEX_GITCODE_REPO = 'your-name/apex-map-data'
npm run dev
```

检查命令通过 [GitCode Raw API](https://docs.gitcode.com/docs/apis/get-api-v-5-repos-owner-repo-raw-path/) 匿名读取默认分支上的两个文件，校验内容、时段和更新时间。预览域名可能返回 403，匿名 API 也可能限流并返回 429。限流后请稍后再试。以上两个命令行工具需要系统的 curl。

桌面端使用 Electron 网络模块。主接口有 3 秒响应时间，失败后地图和赛季分别留出 9 秒和 7 秒读取备用源。启用两个备用源时，剩余时间由 CNB 和 GitCode 各分一半，先尝试 CNB。所有请求失败时沿用本机缓存规则。若已设置 `APEX_RANKED_API_URL`，地图只请求该自定义地址，测试默认路径前请清除此变量。

### 自动更新与发布

1. 在 [共享配置](../../src/shared/gitcode.ts) 将 `DEFAULT_GITCODE_REPO` 设为实际的 `用户名/仓库名`。该路径公开，Worker 和桌面端共用。发布新客户端需要重新构建。仅在本机设置 `APEX_GITCODE_REPO` 不会改变其他用户已安装的版本。
2. 在 GitCode 的「个人设置 → 访问令牌 → 新建访问令牌」中，按[官方指引](https://docs.gitcode.com/docs/help/home/user_center/security_management/user_pat/)为此用途创建有期限的令牌。需要能读取并提交该仓库的文件，如可选范围，仅授权目标仓库。不要开启无关的组织、Issue 或 Webhook 管理权限。确认该身份允许直接向默认分支提交。
3. 在 Cloudflare 控制台打开 `apex-tracker-proxy` 的「设置 → 变量和机密」，新增 **Secret** 类型 `GITCODE_TOKEN`，仅在该处填入令牌。也可以在已登录 Cloudflare 的 `workers/tracker-proxy` 目录运行 `npx wrangler secret put GITCODE_TOKEN`，按提示输入。请勿把令牌写进前端、源码、普通变量或命令行参数。若要单独覆盖 Worker 的目标仓库，可设置普通变量 `GITCODE_REPO`，需与客户端读取的仓库一致。
4. 在项目根目录运行 `npm run deploy:cloudflare` 发布 Worker。地图在北京时间 09:00、赛季在 00:10 起每四小时分别同步。同步失败只记入 Worker 日志，检查 `GitCode mirror failed`、令牌有效期和分支权限。普通客户端请求不会触发写入。发布后用 `npm run gitcode:check` 验证两份文件。

删除 Worker 的 `GITCODE_TOKEN` 可停止写入。桌面端将 `APEX_GITCODE_REPO` 设为 `off` 并重启可临时停用备用源。若公开仓库即将转让或删除，先让用户切换到已停用或更新备用地址的版本。

## 本地联调

在当前 Worker 目录执行以下命令。仅在调试 Tracker.gg 时才需要从 `.dev.vars.example` 复制本地变量文件 `.dev.vars`。

```powershell
npm ci
npm run check
npm run dev
```

另开终端，在仓库根目录执行以下命令。模拟定时任务会访问真实的排位轮换页，写入本地 KV。

```powershell
Invoke-RestMethod 'http://127.0.0.1:8787/__scheduled?cron=0+1+*+*+*'
Invoke-RestMethod 'http://127.0.0.1:8787/__scheduled?cron=10+*%2F4+*+*+*'
Invoke-RestMethod 'http://127.0.0.1:8787/api/ranked-stats'
$env:APEX_RANKED_API_URL = 'http://127.0.0.1:8787/api/ranked'
npm run dev
```

关闭联调终端即可恢复默认云端地址。
