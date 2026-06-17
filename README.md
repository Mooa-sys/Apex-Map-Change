# Apex map

一个用于 Windows 桌面的 Apex Legends 排位地图轮换小组件。

应用使用本地地图轮换配置计算当前排位地图、下一张地图和倒计时，不依赖外部接口。适合放在桌面上快速查看当前排位地图。

## 功能

- 显示当前 Apex 排位地图和本轮结束时间。
- 显示下一张即将轮换的排位地图。
- 新增赛季数据页，显示当前赛季大师/猎杀总人数和猎杀最低分。
- 每分钟自动刷新地图轮换数据。
- 完整模式下可通过鼠标滚轮左右切换“地图页 / 赛季数据页”。
- 简洁模式下可通过鼠标滚轮上下切换“地图页 / 赛季数据页”。
- 支持简洁模式，方便作为桌面小窗常驻。
- 支持中文 / English 界面切换，并会记住上次选择。
- 支持从应用内添加桌面快捷方式，便携版无需安装也可以固定入口。
- 使用本地配置维护地图池和轮换顺序。
- 赛季数据会通过 Cloudflare Worker 中转获取当前 PC 平台的大师/猎杀人数与猎杀最低分。

## 下载与运行

1. 在 GitHub Release 下载 `Apex map.exe`。
2. 双击运行即可，不需要安装。
3. 当前便携版未做代码签名，首次运行时 Windows 可能显示 SmartScreen 或未知发布者提示。

## 开发

先安装依赖：

```powershell
npm install
```

启动开发环境：

```powershell
npm run dev
```

如果要在本地开发时启用赛季数据，请先启动 Worker：

```powershell
cd workers/tracker-proxy
npm install
npm run dev
```

主程序在开发环境下会默认请求 `http://127.0.0.1:8787/ranked-stats`。

<br />

## 动画测试

地图页已实现“堆叠卡片”切换动画：当当前排位地图发生轮换时，当前主卡片会缩小并后退，预备在底部的“下一张”卡片会上移顶替到主视觉位置。

### 手动验证

1. 启动开发环境：

```powershell
npm run dev
```

2. 进入地图页，确认完整模式下底部可以看到一张预备卡片，显示“下一张”地图和开始时间。
3. 等待自然轮换，或临时修改 `src/shared/mapConfig.ts` 里的 `rankedRotationConfig.anchor`，让当前时间接近下一个轮换点，保存后观察动画。
4. 动画触发时确认以下现象：
   - 当前主卡片缩小并轻微上移，像退到后层。
   - 底部预备卡片上移到主视觉区域，没有横向抖动。
   - 新主卡片的标题和时间在上移过程中接管显示。
   - 动画完成后，底部再次出现新的“下一张”预备卡片。

### 回归检查

- 地图未变化时，点击刷新按钮只更新数据和倒计时，不应重复触发堆叠切换动画。
- 切到“赛季页”时，地图轮换即使刷新也不应在后台播放切换动画；回到地图页后应直接显示最新结果。
- 简洁模式下不显示底部预备卡片，双击和拖拽行为保持不变。
- 语言切换后，主卡片和预备卡片的地图名、时间文案都应同步更新。

### 代码检查

- 执行类型检查：

```powershell
npm run typecheck
```

## 检查与构建

执行类型检查并构建：

```powershell
npm run build
```

从 SVG 生成 Windows 图标：

```powershell
npm run generate:icon
```

打包 Windows 目录版本：

```powershell
npm run package:win
```

打包 Windows 便携版：

```powershell
npm run package:portable
```

如果当前环境会遇到 `electron-builder` 的缓存权限、符号链接权限或 GitHub 下载超时问题，可直接使用已经固化好环境变量和参数的一键重打包脚本：

```powershell
npm run package:portable:stable
```

正式 Windows 打包使用 `build/icon.ico`。可编辑源文件优先使用 `build/icon.svg`；如果不存在，则使用 `build/icon_256.svg` 生成 ICO。替换 SVG 后运行 `npm run generate:icon` 即可重新生成 ICO。

## 地图轮换配置

地图轮换数据维护在 `src/shared/mapConfig.ts`。

当排位地图池发生变化时，通常只需要更新以下配置：

- `allMaps`：所有支持的地图、中文名和对应背景样式。
- `rankedRotationConfig.rankedMapNames`：当前排位轮换中的三张地图，按轮换顺序填写。
- `rankedRotationConfig.anchor`：已知轮换起点时间，对应 `rankedMapNames` 中第一张地图的开始时间。
- `rankedRotationConfig.slotMinutes`：每张地图持续时间，当前默认值为 270 分钟。
- `rankedRotationConfig.upcomingCount`：界面中预计算的后续地图数量。

当前配置以 `2026-05-25 16:00` 作为锚点，轮换顺序为：

```text
Broken Moon -> Storm Point -> Olympus
```

## 赛季数据资源与占位说明

- 赛季数据图标资源目录：`src/renderer/public/ranked-icons/`
- 预留文件名：
  - `master.png`
  - `predator.png`
- 推荐规格：
  - 格式优先 `PNG` 透明背景；如果你有矢量资源，也可以改成 `SVG`
  - 推荐分辨率 `128x128` 或 `256x256`
  - 图标主体尽量居中，四周预留 8% 到 12% 安全边距
- 当前赛季数据页会优先请求 Cloudflare Worker 的 `/ranked-stats` 接口，并支持继续追加阿里云 FC 作为生产环境备用地址。
- 开发环境默认使用本地 Worker 地址：`http://127.0.0.1:8787/ranked-stats`
- 默认生产地址顺序：
  - `https://apex-tracker-proxy.mmfan404.workers.dev/ranked-stats`
  - `https://apex-map-exhidqgabr.cn-shenzhen.fcapp.run/ranked-stats`
- 如需覆盖默认地址，仍可使用环境变量 `RANKED_STATS_WORKER_URL`
- `RANKED_STATS_WORKER_URL` 支持单个 URL，也支持按顺序填写多个 URL，使用英文逗号或换行分隔。
- 阿里云 FC 上传版本目录：`workers/tracker-proxy/aliyun-fc/`

## 项目结构

```text
src/main       Electron 主进程
src/preload    预加载脚本，提供渲染进程访问接口
src/renderer   React 渲染层和样式
src/shared     地图轮换配置与计算逻辑
test           Vitest 测试
```

## 技术栈

- Electron
- electron-vite
- React
- TypeScript
- Vitest

## License

MIT
