import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import electron from 'electron';
import { version } from '../../package.json';
import { createAppUpdateService } from './appUpdate';
import { createMapService, downloadSchedule } from './mapService';
import { startRankedApi } from './rankedApi';
import { createRankedStatsService } from './rankedStats';
import { setWindowPinned } from './windowDock';
import { createWidgetWindow } from './widgetWindow';
import { attachWindowTray, hideToTray, showFromTray } from './windowTray';
import { RANKED_URL } from '../shared/rankedSchedule';
import { SEASON_COUNTDOWN_URL, STATS_URL } from '../shared/rankedStats';
import { DEFAULT_PINNED, WINDOW_SIZE } from '../shared/windowConfig';

const { app, BrowserWindow, ipcMain, screen, shell } = electron;
const isDev = Boolean(process.env.ELECTRON_RENDERER_URL);
const WINDOW_MARGIN = 14;

function createDesktopShortcut() {
  if (!app.isPackaged || process.platform !== 'win32') return false;
  const shortcut = join(app.getPath('desktop'), 'Apex Map Change.lnk');
  const target = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  try {
    if (existsSync(shortcut)) return shell.readShortcutLink(shortcut).target === target;
    return shell.writeShortcutLink(shortcut, 'create', {
      target, cwd: dirname(target), icon: target, iconIndex: 0
    });
  } catch {
    return false;
  }
}

const widgets = new WeakMap<electron.BrowserWindow, ReturnType<typeof createWidgetWindow>>();

function widgetFor(event: electron.IpcMainEvent | electron.IpcMainInvokeEvent) {
  const window = BrowserWindow.fromWebContents(event.sender);
  return window ? widgets.get(window) : undefined;
}

function createWindow(): void {
  const window = new BrowserWindow({
    ...WINDOW_SIZE,
    minWidth: WINDOW_SIZE.width,
    minHeight: WINDOW_SIZE.height,
    maxWidth: WINDOW_SIZE.width,
    maxHeight: WINDOW_SIZE.height,
    frame: false,
    resizable: false,
    alwaysOnTop: DEFAULT_PINNED,
    show: false,
    title: 'Apex Map Change',
    backgroundColor: '#00000000',
    transparent: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  setWindowPinned(window, DEFAULT_PINNED);
  const widget = createWidgetWindow(window, screen);
  widgets.set(window, widget);
  window.once('ready-to-show', () => {
    const { workArea } = screen.getPrimaryDisplay();
    const x = workArea.x + Math.max(0, workArea.width - WINDOW_SIZE.width - WINDOW_MARGIN);
    const y = workArea.y + Math.max(0, workArea.height - WINDOW_SIZE.height - WINDOW_MARGIN);
    widget.initialize({ x, y, ...WINDOW_SIZE });
    if (process.platform === 'win32') attachWindowTray(window, widget.reveal, widget.reducedMotion);
    window.showInactive();
  });

  window.on('restore', widget.reveal);
  window.on('focus', widget.reveal);
  window.once('closed', widget.dispose);

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === RANKED_URL || url === STATS_URL || url === SEASON_COUNTDOWN_URL) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', event => event.preventDefault());

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(async () => {
  const cacheDir = join(process.env.LOCALAPPDATA || app.getPath('appData'), 'ApexMapChange');
  const bundledDir = join(__dirname, 'snapshots');
  const bundled = (name: string) => app.isPackaged && existsSync(bundledDir) ? join(bundledDir, name) : undefined;
  // Use the desktop's network settings, including the user's system proxy.
  const service = createMapService(join(cacheDir, 'ranked.json'), (url, timeout) =>
    downloadSchedule((target, init) => electron.net.fetch(target, init), url, timeout),
    Date.now, bundled('ranked.json'));
  if (process.argv.includes('--sync-ranked')) {
    const result = await service.getRotation(true);
    app.exit(result.error ? 1 : 0);
    return;
  }
  if (process.platform === 'win32') {
    // Reopening the shortcut restores the existing widget, even while hidden in the tray.
    if (!app.requestSingleInstanceLock()) {
      app.quit();
      return;
    }
    app.setAppUserModelId(process.execPath);
    app.on('second-instance', () => {
      const [window] = BrowserWindow.getAllWindows();
      if (!window) return;
      const widget = widgets.get(window);
      if (widget) showFromTray(window, widget.reveal);
    });
  }

  // Never connect to another process that happens to own the default port.
  // If the port is occupied, this window can still read our validated schedule.
  const api = await startRankedApi(service).catch(() => null);
  if (api) app.once('before-quit', api.close);
  ipcMain.handle('map-rotation:get', (_event, force?: boolean) => (api ?? service).getRotation(Boolean(force)));
  const getRankedStats = createRankedStatsService((url, init) => electron.net.fetch(url, init), Date.now, {
    cacheFile: join(cacheDir, 'stats.json'), bundledFile: bundled('stats.json')
  });
  ipcMain.handle('ranked-stats:get', (_event, force?: boolean) => getRankedStats(Boolean(force)));
  const updates = createAppUpdateService(version, app.getPath('temp'), (url, init) => electron.net.fetch(url, init));
  let launching = false;
  ipcMain.handle('update:check', event => {
    if (!widgetFor(event) || event.senderFrame !== event.sender.mainFrame) return { status: 'error' };
    return updates.check();
  });
  ipcMain.handle('update:install', async (event, release: string) => {
    if (launching || !widgetFor(event) || event.senderFrame !== event.sender.mainFrame) return false;
    launching = true;
    try {
      // The renderer can only accept the version offered by the main process.
      const path = await updates.download(release, percent => {
        if (!event.sender.isDestroyed()) event.sender.send('update:progress', percent);
      });
      // Let the wizard own shutdown, so cancelling it leaves the widget running.
      return !event.sender.isDestroyed() && (await shell.openPath(path)) === '';
    } catch {
      return false;
    } finally {
      launching = false;
    }
  });
  ipcMain.handle('window:create-shortcut', createDesktopShortcut);
  ipcMain.handle('window:minimize', (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    if (window && !hideToTray(window)) window.minimize();
  });
  ipcMain.handle('window:always-on-top', (event, value: boolean) => widgetFor(event)?.setPinned(Boolean(value)));
  ipcMain.handle('window:dock-reveal', (event) => widgetFor(event)?.reveal());
  ipcMain.handle('window:compact', (event, value: boolean) => widgetFor(event)?.setCompactMode(Boolean(value)));
  ipcMain.on('window:layout-done', (event, id: number) => widgetFor(event)?.finish(id));
  ipcMain.on('window:reduced-motion', (event, value: boolean) => widgetFor(event)?.setReducedMotion(Boolean(value)));
  ipcMain.handle('window:close', (event) => BrowserWindow.fromWebContents(event.sender)?.close());
  ipcMain.handle('window:drag-start', (event) => widgetFor(event)?.startDrag());
  ipcMain.handle('window:drag-move', (event) => widgetFor(event)?.moveDrag());
  ipcMain.handle('window:drag-end', (event) => widgetFor(event)?.finishDrag());

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
