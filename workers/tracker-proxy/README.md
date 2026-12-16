# Apex 排位接口

`apex-tracker-proxy` 提供地图日程、赛季统计及健康检查。客户端只需要公开的 HTTPS 地址。

## 线上接口

| 路径 | 说明 |
| --- | --- |
| `GET /api/ranked` | 当前排位地图和已发布的后续时段，支持跨域读取 |
| `GET /health` | Worker 的服务名和运行状态 |
| `GET /ranked-stats` | PC 赛季大师及猎杀总人数、猎杀人数和最低分 |

```js
const response = await fetch('https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked')
const { data, isStale, error } = await response.json()
if (!response.ok || !data) throw new Error(error || '地图日程暂不可用')
console.log(data.current.mapZh, new Date(data.current.endMs), data.upcoming, isStale)
```

地图数据包含 `data.current`、`data.upcoming` 和 ISO 格式的 `data.fetchedAt`。每轮包含 `map`、`mapZh`、`startMs`、`endMs` 及北京时间 `start` 和 `end`。区间为 `[startMs, endMs)`，客户端可按设备时区显示。

`wrangler.jsonc` 中的 `0 1 * * *` 每天在 UTC 01:00（北京时间 09:00）触发。Worker 从 [Apex Legends Status](https://apexlegendsstatus.com/current-map/battle_royale/ranked) 读取排位日程，用项目根目录下的 `src/shared` 代码校验后写入 KV 绑定 `RANKED_SCHEDULE`。部署构建需要仓库中的共享文件。

首次请求没有可用日程时会自动抓取。正常请求只读取 KV。更新失败时保留上一份有效日程，北京时间 09:02 后仍未更新会返回 `isStale: true`。无可用日程且抓取失败时返回 HTTP 503 和 `data: null`。普通请求无法强制刷新上游。

## 发布

Windows 下从仓库根目录执行 `npm run deploy:cloudflare`。脚本在需要时安装依赖并引导登录，检查目标 Worker 的部署记录，再发布并验证。Wrangler 首次部署时自动创建 KV 命名空间，后续发布沿用该绑定。配置中保留已有变量，定时任务按 `wrangler.jsonc` 发布。

赛季统计可选用 Worker Secret `TRACKER_GG_API_KEY`。没有该密钥或 Tracker.gg 暂不可用时，统计接口读取 apexranked.com。地图日程无需密钥。不要将真实密钥写入源码或客户端。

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
$env:APEX_RANKED_API_URL = 'http://127.0.0.1:8787/api/ranked'
npm run dev
```

关闭联调终端即可恢复默认云端地址。
