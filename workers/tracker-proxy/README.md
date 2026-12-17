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
