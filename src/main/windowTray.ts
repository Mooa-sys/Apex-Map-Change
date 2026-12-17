import { join } from 'node:path';
import electron from 'electron';

const { app, Menu, nativeImage, Tray } = electron;
type TrayState = {
  tray: electron.Tray;
  reducedMotion: () => boolean;
  fade?: { target: 0 | 1; timer: NodeJS.Timeout };
};
const trays = new Map<electron.BrowserWindow, TrayState>();

function stopFade(state: TrayState): void {
  clearInterval(state.fade?.timer);
  state.fade = undefined;
}

function activeTray(window: electron.BrowserWindow) {
  const state = trays.get(window);
  if (!state || !state.tray.isDestroyed()) return state;
  stopFade(state);
  trays.delete(window);
  window.setSkipTaskbar(false);
  window.setIgnoreMouseEvents(false);
  window.setOpacity(1);
  return undefined;
}

function fade(window: electron.BrowserWindow, state: TrayState, target: 0 | 1, immediate: boolean) {
  if (!immediate && state.fade?.target === target) return;
  stopFade(state);
  const from = window.getOpacity();
  const duration = Math.abs(target - from) * (target ? 160 : 128);
  function finish() {
    stopFade(state);
    // Keep a hidden window at zero until it is shown again. Restoring opacity
    // in the same tick as hide() can briefly expose the last frame on Windows.
    window.setOpacity(target);
    if (!target) window.hide();
    window.setIgnoreMouseEvents(false);
  }
  if (immediate || duration < 16) return finish();

  window.setIgnoreMouseEvents(!target);
  const start = performance.now();
  const timer = setInterval(() => {
    if (window.isDestroyed()) return stopFade(state);
    if (!activeTray(window)) return;
    const t = (performance.now() - start) / duration;
    if (t >= 1 || state.reducedMotion()) return finish();
    window.setOpacity(from + (target - from) * t * (2 - t));
  }, 16);
  state.fade = { target, timer };
}

export function hideToTray(window: electron.BrowserWindow): boolean {
  if (window.isDestroyed()) return false;
  const state = activeTray(window);
  if (!state) return false;
  if (window.isVisible()) {
    fade(window, state, 0, window.isMinimized() || state.reducedMotion());
  }
  return true;
}

export function showFromTray(window: electron.BrowserWindow, reveal: () => void): void {
  if (window.isDestroyed()) return;
  const state = activeTray(window);
  const immediate = !state || state.reducedMotion();
  if (!window.isVisible() || window.isMinimized()) {
    window.setOpacity(immediate ? 1 : 0);
  }
  if (window.isMinimized()) window.restore();
  reveal();
  window.show();
  if (state) fade(window, state, 1, immediate);
}

export function attachWindowTray(
  window: electron.BrowserWindow,
  reveal: () => void,
  reducedMotion: () => boolean = () => false
): void {
  const show = () => showFromTray(window, reveal);
  let tray: electron.Tray | undefined;
  try {
    const icon = nativeImage.createFromPath(join(app.getAppPath(), 'build', 'icon.png'));
    if (icon.isEmpty()) throw new Error('Missing tray icon');
    tray = new Tray(icon.resize({ width: 32, height: 32 }));
    if (tray.isDestroyed()) throw new Error('Cannot initialize tray');
    const zh = app.getLocale().startsWith('zh');
    tray.setToolTip('Apex Map Change');
    tray.on('click', show);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: zh ? '显示小组件' : 'Show widget', click: show },
      { label: zh ? '隐藏小组件' : 'Hide widget', click: () => hideToTray(window) },
      { type: 'separator' },
      { label: zh ? '退出' : 'Quit', click: () => app.quit() }
    ]));
    // Never remove the taskbar entry before the alternative controls are ready.
    window.setSkipTaskbar(true);
  } catch (error) {
    if (tray && !tray.isDestroyed()) tray.destroy();
    console.warn('System tray unavailable. Keeping the taskbar button.', error);
    return;
  }

  const state = { tray, reducedMotion };
  trays.set(window, state);
  window.on('minimize', () => hideToTray(window));
  window.once('closed', () => {
    stopFade(state);
    trays.delete(window);
    if (!tray.isDestroyed()) tray.destroy();
  });
}
