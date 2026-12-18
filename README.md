<p align="center">
  <img src="src/renderer/public/mark.svg" width="54" alt="" />
</p>

<h1 align="center">Apex Map Change</h1>

<p align="center"><strong>现在排位打哪张图？想玩的那张还要等多久？</strong></p>
<p align="center">
  <a href="https://github.com/Mooa-sys/Apex-Map-Change/releases/download/v3.0.8/Apex-Map-Change-Setup-3.0.8-x64.exe"><strong>下载 Windows 安装版</strong></a>
  · <a href="https://github.com/Mooa-sys/Apex-Map-Change/releases/download/v3.0.8/Apex-Map-Change-3.0.8-Windows-x64.zip">免安装 ZIP</a>
  · <a href="https://github.com/Mooa-sys/Apex-Map-Change/releases/tag/v3.0.8">v3.0.8 发布说明</a>
</p>

## 产品介绍

Apex Map Change 是一款放在 Windows 桌面上的 **Apex Legends 排位地图轮换小组件**。不用启动游戏，扫一眼就能看到当前地图、剩余时间和接下来两张地图的开场时间。你可以按地图查日程，也可以选好一场，让小组件在开场时静音提醒你。

<p align="center">
  <img src="docs/widget.png" width="344" alt="当前是电力区域，下一张世界尽头在 14:00 开始。日历左侧的奖杯可打开赛季数据" />
  &nbsp;
  <img src="docs/schedule.png" width="344" alt="完整轮换日程，支持按地图筛选和设置开场提醒" />
</p>

比如你今天只想玩**世界尽头**。上图里电力区域要到 14:00 才结束。点一下世界尽头旁的铃铛，就可以把小窗收回屏幕边缘，继续做手头的事。等地图切换，Windows 会发来一条静音通知。

> 截图是操作示例。实际日程会随排位轮换更新，时间按电脑本地时区显示。

## 下载与安装

适用于 **Windows x64**，支持中文和 English。无需注册账号。安装包和免安装版均不附带地图或赛季数据，首次使用需要联网。

| 选择 | 使用方式 |
| --- | --- |
| [安装版 EXE](https://github.com/Mooa-sys/Apex-Map-Change/releases/download/v3.0.8/Apex-Map-Change-Setup-3.0.8-x64.exe) | 适合长期使用。跟随向导选择安装位置和桌面快捷方式，之后可从开始菜单启动。 |
| [免安装 ZIP](https://github.com/Mooa-sys/Apex-Map-Change/releases/download/v3.0.8/Apex-Map-Change-3.0.8-Windows-x64.zip) | 完整解压到一个新目录，双击其中的 `Apex Map Change.exe`。请保留同目录下的资源文件。 |

**从旧版升级**　已安装旧版的用户可直接运行上方的新版安装向导。向导会沿用已安装目录，点击「开始更新」后自动关闭该目录中正在运行的小组件，包括隐藏在托盘里的窗口。若程序未能正常退出，向导会暂停更新并提示重试。使用免安装版时，请先退出旧程序，再解压新版 ZIP 或改用安装版。

**检查更新**　v3.0.4 起，在「更多」底部点击「检查更新」即可查询 [GitHub 最新正式版](https://github.com/Mooa-sys/Apex-Map-Change/releases/latest)。有新版时，点击「下载 v…」获取 Windows x64 安装包。下载期间可以返回地图，校验 SHA-256 通过后会打开安装向导。取消向导会保留正在运行的小组件。下载需要能访问 GitHub 及其发布文件服务。

本版未做代码签名。发布页提供 [SHA-256 校验文件](https://github.com/Mooa-sys/Apex-Map-Change/releases/download/v3.0.8/SHA256SUMS.txt)，可用 PowerShell 的 `Get-FileHash` 核对下载文件。

<details>
<summary>查看安装向导</summary>

<img src="docs/installer.png" width="592" alt="安装向导，支持更改安装位置和创建桌面快捷方式" />

</details>

## 找到想玩的场次

1. **看轮换。** 首页显示当前地图的结束时间和剩余时长。点击右上角日历查看已发布的全部场次，结束时间旁的 `+1` 表示跨到第二天。
2. **按地图筛选。** 点击首页下方任意一张地图，或在日历右上角选择地图，查看它接下来的出场时间。展开筛选菜单后，可以用方向键选择地图，按 Enter 确认，按 Esc 收起。
3. **设置提醒。** 点击场次旁的铃铛，再点一次即可取消。请允许 Windows 通知并保持小组件运行，最小化到托盘后仍可接收提醒。退出程序会清除本次设置的提醒。日程调整时，已不匹配的提醒会自动取消。

## 放到桌面一侧

<p align="center">
  <img src="docs/docking.gif" width="388" alt="小窗贴靠右侧，展开、缩小、滑入边缘，再从箭头处唤回" />
</p>

| 你想做的事 | 操作 |
| --- | --- |
| 留一张小卡片 | 点击右上角的缩小按钮。精简模式顶部优先显示最近的提醒，否则显示下一张地图。 |
| 暂时让出桌面 | 把精简小窗拖到屏幕左侧或右侧。鼠标移开后自动收起，悬停或点击箭头即可唤回。 |
| 展开后继续贴边 | 双击小窗、点击展开或按 `Esc`。展开期间暂停自动收起，再次缩小会回到原来的停靠位置。拖离边缘可取消停靠。 |
| 控制置顶 | 默认置顶，在「更多」里可以关闭。贴边时侧条和精简小窗临时置顶，展开或拖离后恢复你的设置。 |
| 隐藏或退出 | 在「更多」里点最小化，单击系统托盘图标唤回。右键图标可显示、隐藏或退出。图标可能在任务栏右侧的隐藏图标菜单中。 |

展开、缩小和贴边滑动都能中途反向。托盘隐藏和唤回使用淡入淡出。关闭系统动画后，小组件会直接切换状态。

## 赛季数据与偏好

<p align="center">
  <img src="docs/settings.png" width="344" alt="更多页，可切换中英文、设置置顶、同步日程和检查软件更新" />
  &nbsp;
  <img src="docs/season.png" width="344" alt="赛季数据页，显示大师和猎杀者的人数、占比、PC 猎杀线 RP 和新赛季预计开启倒计时" />
</p>

- **赛季数据**　v3.0.2 起点击首页日历左侧的奖杯即可查看，按 `Esc` 或点返回箭头回到地图。大师和猎杀者分开统计，人数及占比来自 [Apex Legends Status 排位分布](https://apexlegendsstatus.com/game-stats/ranked-distribution)收录的本赛段活跃玩家。将鼠标移到人数上可查看样本总量。仅[猎杀线](https://apexlegendsstatus.com/points-for-predator)限定 PC 平台。
- **新赛季倒计时**　赛季页会显示下一赛季预计开启的本地日期、时间和剩余时长。点击该行可查看 [ALS 倒计时](https://apexlegendsstatus.com/new-season-countdown)。当前赛季的第二赛段还会参考 [ApexRanked 的下次排位重置时间](https://apexranked.com/apex-ranked-reset)。换段、时间冲突、主来源缺失或日期已过时显示「待确认」。最终时间以 [EA 官方公告](https://help.ea.com/en/articles/apex-legends/seasons-and-updates/)为准。
- **赛季更新**　Cloudflare 每 4 小时抓取一次，北京时间为 00:10、04:10、08:10、12:10、16:10、20:10。底部的「网页更新」表示站点更新排位分布的时间。将鼠标移到该时间上，或按 `Tab` 聚焦，即可查看云端抓取时间。点击刷新会重新读取[赛季数据接口](https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked-stats)。
- **界面语言**　可切换中文和英文。语言和置顶偏好会保留到下次启动。
- **桌面快捷方式**　点击「更多」右上角的方框箭头即可创建，免安装版同样支持。

## 日程同步与常见问题

**为什么刚同步，数据更新时间却没变？**

「上次检查」表示这台电脑最近一次成功读取云端日程的时间。「数据更新」表示云端抓取这份日程的时间。若两次检查拿到同一份日程，只有「上次检查」会变化。手动刷新也遵循这个规则。

**电脑关机后，明天的轮换还会更新吗？**

会。Cloudflare Worker 每天北京时间 09:00 从 [Apex Legends Status 排位轮换页](https://apexlegendsstatus.com/current-map/battle_royale/ranked) 获取日程。小组件在启动时同步，持续运行时会在北京时间 09:02 后检查新日程。每次切图由本机按日程计算。多台设备可以共用同一份云端日程，提醒和偏好各自保存在本机。

**显示「缓存」或「暂无有效日程」怎么办？**

小组件使用 Windows 系统网络设置。部分网络可能无法访问 [Cloudflare 地图接口](https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked)。主接口失败或 3 秒未响应时，小组件会依次尝试[腾讯云 CNB](https://cnb.cool/apex-map-data/apex-map-data) 和 GitCode。公开接口可能暂时限流，可稍后在「更多」或「赛季数据」里手动刷新。

联网成功后，小组件会在本机保存数据。打开「更多」，在数据来源旁可以查看当前使用缓存的是地图、赛季还是两者。日程只使用覆盖当前时段的数据，赛季统计最多保留 24 小时。没有有效日程且同步失败时，界面会显示「暂无有效日程」。

## 开发与构建

项目使用 Electron、React 和 TypeScript。安装 Node.js 后，在项目根目录运行以下命令。

```powershell
npm ci
npm run dev
```

| 命令 | 用途 |
| --- | --- |
| `npm run preview` | 在浏览器中预览地图和赛季数据界面，使用独立缓存。窗口和托盘功能请在 Electron 中测试。 |
| `npm test` | 运行离线测试，覆盖轮换、数据校验、缓存、窗口和托盘交互。 |
| `npm run cnb:check` | 匿名读取 CNB 两份公开 JSON，检查格式、当前地图覆盖范围和赛季统计时效。 |
| `npm run build` | 运行类型检查并构建应用。 |
| `npm run package:setup` | 在 Windows x64 上用 electron-builder、WiX 和 .NET Framework 生成安装向导。EXE 位于 `release`，免安装目录为 `release/setup/win-unpacked`。 |
| `npm run test:setup` | 在 Windows 交互式桌面上启动向导，检查首屏控件并取消，不执行安装。 |
| `npm run test:upgrade` | 用独立的 Electron 测试进程检查升级时的正常退出、托盘隐藏、路径隔离和超时处理。 |
| `npm run package:win` | 仅构建 Windows 应用目录。 |
| `npm run package:portable` | 生成单文件便携版。 |

构建正式版时，运行 `npm run package:setup`，从同一次构建的 `release/setup/win-unpacked` 生成 ZIP。发布标签使用 `v主版本.次版本.修订号`，在 Release 中附上 `Apex-Map-Change-Setup-版本号-x64.exe` 和 `SHA256SUMS.txt`。校验文件每行依次为 SHA-256、两个空格和文件名，安装包只保留一条记录。客户端优先读取 GitHub 提供的文件摘要，API 限流时可使用校验文件检查更新。

### 数据接口

```powershell
$rotation = Invoke-RestMethod -Uri 'https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked'
$rotation.data.current
$rotation.data.upcoming
```

- 接口返回当前及后续场次。时间戳 `startMs` 和 `endMs` 使用 Unix 毫秒，区间包含起点、不包含终点。字符串 `start`、`end` 使用北京时间。
- 应用运行时还可访问 `http://127.0.0.1:17342/api/ranked`。端口仅绑定回环地址。若端口被占用，应用直接读取内部服务。日程和赛季缓存分别保存在 `%LOCALAPPDATA%\ApexMapChange` 下的 `ranked.json` 和 `stats.json`。
- 维护者可运行 `npm run deploy:cloudflare -- -CheckOnly` 检查构建，使用 `npm run deploy:cloudflare` 发布 Worker。使用桌面端无需自行部署。
- Worker 定时更新成功后，将同一份公开数据分别发送给[腾讯云 CNB](workers/tracker-proxy/README.md#腾讯云-cnb-备用源)和 GitCode。CNB 通过[构建配置](scripts/cnb/.cnb.yml)接收 JSON、校验并提交到 `main`，无需从 GitCode 或 Worker 拉取。用户无需登录 CNB。将 `APEX_CNB_REPO` 设为 `off` 可在本机停用，设为其他公开 CNB 仓库路径可进行测试。
- 维护者可为地图和赛季数据配置 [GitCode 备用源](workers/tracker-proxy/README.md#gitcode-备用源)。启用后，主接口超时、报错或返回无效数据时，小组件会匿名读取公开的 JSON 文件，再按本机时间计算当前地图。使用已配置的客户端无需 GitCode 账号。

[Worker 接口与部署说明](workers/tracker-proxy/README.md) · [小组件设计评审](docs/review.md) · [MIT 许可证](LICENSE)
