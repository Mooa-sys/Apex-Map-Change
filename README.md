<p align="center">
  <img src="src/renderer/public/mark.svg" width="54" alt="" />
</p>

<h1 align="center">Apex Map Change</h1>

<p align="center"><strong>现在排位打哪张图？想玩的那张还要等多久？</strong></p>
<p align="center">
  <a href="https://github.com/Mooa-sys/apex-map-rotation-desktop-widget/releases/download/v3.0.0/Apex-Map-Change-Setup-3.0.0-x64.exe"><strong>下载 Windows 安装版</strong></a>
  · <a href="https://github.com/Mooa-sys/apex-map-rotation-desktop-widget/releases/download/v3.0.0/Apex-Map-Change-3.0.0-Windows-x64.zip">免安装 ZIP</a>
  · <a href="https://github.com/Mooa-sys/apex-map-rotation-desktop-widget/releases/tag/v3.0.0">v3.0.0 发布说明</a>
</p>

## 产品介绍

Apex Map Change 是一款放在 Windows 桌面上的 **Apex Legends 排位地图轮换小组件**。不用启动游戏，扫一眼就能看到当前地图、剩余时间和接下来两张地图的开场时间。你可以按地图查日程，也可以选好一场，让小组件在开场时静音提醒你。

<p align="center">
  <img src="docs/widget.png" width="344" alt="当前是风暴点，下一张电力区域在 20:00 开始" />
  &nbsp;
  <img src="docs/schedule.png" width="344" alt="完整轮换日程，支持按地图筛选和设置开场提醒" />
</p>

比如你今晚只想玩**电力区域**。上图里风暴点要到 20:00 才结束。点一下电力区域旁的铃铛，就可以把小窗收回屏幕边缘，继续做手头的事。等地图切换，Windows 会发来一条静音通知。

> 截图是操作示例。实际日程会随排位轮换更新，时间按电脑本地时区显示。

## 下载与安装

适用于 **Windows x64**，支持中文和 English。首次启动需要联网读取日程，无需注册账号。

| 选择 | 使用方式 |
| --- | --- |
| [安装版 EXE](https://github.com/Mooa-sys/apex-map-rotation-desktop-widget/releases/download/v3.0.0/Apex-Map-Change-Setup-3.0.0-x64.exe) | 适合长期使用。跟随向导选择安装位置和桌面快捷方式，之后可从开始菜单启动。 |
| [免安装 ZIP](https://github.com/Mooa-sys/apex-map-rotation-desktop-widget/releases/download/v3.0.0/Apex-Map-Change-3.0.0-Windows-x64.zip) | 完整解压到一个新目录，双击其中的 `Apex Map Change.exe`。请保留同目录下的资源文件。 |

**从旧版升级**　先退出正在运行的小组件。使用托盘版时，右键托盘图标并选择「退出」。已安装的用户运行新版向导即可沿用原目录。使用 v2 的 `Apex map.exe` 时，请改用上表中的新版程序。启动后点右上角「更多」，可核对版本号 **v3.0.0**。

本版未做代码签名。发布页提供 [SHA-256 校验文件](https://github.com/Mooa-sys/apex-map-rotation-desktop-widget/releases/download/v3.0.0/SHA256SUMS.txt)，可用 PowerShell 的 `Get-FileHash` 核对下载文件。

<details>
<summary>查看安装向导</summary>

<img src="docs/installer.png" width="592" alt="安装向导，支持更改安装位置和创建桌面快捷方式" />

</details>

## 找到想玩的场次

1. **看轮换。** 首页显示当前地图的结束时间和剩余时长。点击右上角日历查看已发布的全部场次，结束时间旁的 `+1` 表示跨到第二天。
2. **按地图筛选。** 点击首页下方任意一张地图，或在日历右上角选择地图，查看它接下来的出场时间。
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
  <img src="docs/settings.png" width="344" alt="更多页，可查看版本、切换中英文、设置置顶和手动检查日程" />
  &nbsp;
  <img src="docs/season.png" width="344" alt="PC 赛季数据页，显示大师及以上人数、猎杀者人数和猎杀线 RP" />
</p>

- **赛季数据**　在「更多」底部打开，查看当前 PC 赛季的大师及以上人数、猎杀者人数和猎杀线 RP。大师及以上人数已经包含猎杀者。
- **界面语言**　可切换中文和英文。语言和置顶偏好会保留到下次启动。
- **桌面快捷方式**　点击「更多」右上角的方框箭头即可创建，免安装版同样支持。

## 日程同步与常见问题

**为什么刚同步，数据更新时间却没变？**

「上次检查」表示这台电脑最近一次成功读取云端日程的时间。「数据更新」表示云端抓取这份日程的时间。若两次检查拿到同一份日程，只有「上次检查」会变化。手动刷新也遵循这个规则。

**电脑关机后，明天的轮换还会更新吗？**

会。Cloudflare Worker 每天北京时间 09:00 从 [Apex Legends Status 排位轮换页](https://apexlegendsstatus.com/current-map/battle_royale/ranked) 获取日程。小组件在启动时同步，持续运行时会在北京时间 09:02 后检查新日程。每次切图由本机按日程计算。多台设备可以共用同一份云端日程，提醒和偏好各自保存在本机。

**显示「缓存」或「暂无有效日程」怎么办？**

小组件使用 Windows 系统网络设置。先用浏览器打开[地图接口](https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked)，确认当前网络能访问，再到「更多」里点击刷新。部分网络可能无法访问 `workers.dev`。网络异常时，仍覆盖当前时段的缓存可以继续使用，客户端会定时重试。缓存过期且同步失败时，界面会显示「暂无有效日程」。

## 开发与构建

项目使用 Electron、React 和 TypeScript。安装 Node.js 后，在项目根目录运行以下命令。

```powershell
npm ci
npm run dev
```

| 命令 | 用途 |
| --- | --- |
| `npm run preview` | 在浏览器中预览地图界面，使用独立缓存。窗口、托盘和赛季数据功能请在 Electron 中测试。 |
| `npm test` | 运行离线测试，覆盖轮换、数据校验、缓存、窗口和托盘交互。 |
| `npm run build` | 运行类型检查并构建应用。 |
| `npm run package:setup` | 在 Windows x64 上用 electron-builder、WiX 和 .NET Framework 生成安装向导。EXE 位于 `release`，免安装目录为 `release/setup/win-unpacked`。 |
| `npm run test:setup` | 在 Windows 交互式桌面上启动向导，检查首屏控件并取消，不执行安装。 |
| `npm run package:win` | 仅构建 Windows 应用目录。 |
| `npm run package:portable` | 生成单文件便携版。 |

### 数据接口

```powershell
$rotation = Invoke-RestMethod -Uri 'https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked'
$rotation.data.current
$rotation.data.upcoming
```

- 接口返回当前及后续场次。时间戳 `startMs` 和 `endMs` 使用 Unix 毫秒，区间包含起点、不包含终点。字符串 `start`、`end` 使用北京时间。
- 应用运行时还可访问 `http://127.0.0.1:17342/api/ranked`。端口仅绑定回环地址。若端口被占用，应用直接读取内部服务。本机日程缓存位于 `%LOCALAPPDATA%\ApexMapChange\ranked.json`。
- 维护者可运行 `npm run deploy:cloudflare -- -CheckOnly` 检查构建，使用 `npm run deploy:cloudflare` 发布 Worker。使用桌面端无需自行部署。

[Worker 接口与部署说明](workers/tracker-proxy/README.md) · [小组件设计评审](docs/review.md) · [MIT 许可证](LICENSE)
