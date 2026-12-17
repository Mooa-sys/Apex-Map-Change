import type { BrowserWindow, Point, Rectangle } from 'electron';
import { getPeekBounds, isPointerOverDock, type DockEdge } from '../shared/windowConfig';

type DockWindow = Pick<BrowserWindow, 'isAlwaysOnTop' | 'setAlwaysOnTop' | 'isMinimized' | 'isDestroyed'>;

export function setWindowPinned(window: Pick<DockWindow, 'isAlwaysOnTop' | 'setAlwaysOnTop'>, pinned: boolean) {
  if (window.isAlwaysOnTop() === pinned) return;
  window.setAlwaysOnTop(pinned);
  // Electron's default floating level can lose its topmost flag behind the Windows taskbar.
  if (pinned && process.platform === 'win32' && !window.isAlwaysOnTop()) {
    window.setAlwaysOnTop(true, 'pop-up-menu');
  }
}

export function attachDock(
  window: DockWindow,
  bounds: Rectangle,
  edge: DockEdge,
  pointer: () => Point | null,
  resize: (bounds: Rectangle, peek: DockEdge | null) => void
) {
  let pinned = window.isAlwaysOnTop();
  const handle = getPeekBounds(bounds, edge);
  let collapsed = false;
  let hideAt = 0;
  let hovering = false;
  // Keep both the handle and the revealed card above ordinary windows, without taking focus.
  setWindowPinned(window, true);

  function reveal() {
    hovering = false;
    // Give the user time to move from the tray icon to the card.
    hideAt = Date.now() + 1800;
    if (!collapsed) return;
    collapsed = false;
    resize(bounds, null);
  }

  // Native hit testing still works if the renderer is throttled or misses a pointer event.
  const timer = setInterval(() => {
    const point = window.isMinimized() ? null : pointer();
    if (!point) {
      hovering = false;
      return;
    }
    // During a slide the host and even the old card are wider than the handle.
    if (isPointerOverDock(point, collapsed ? handle : bounds)) {
      // Ignore a cursor just crossing the handle. Explicit clicks call reveal directly.
      if (collapsed && hovering) reveal();
      hovering = collapsed;
      hideAt = 0;
      return;
    }
    hovering = false;
    if (collapsed) return;
    hideAt ||= Date.now() + 350;
    if (Date.now() >= hideAt) {
      collapsed = true;
      resize(handle, edge);
    }
  }, 50);

  return {
    reveal,
    setPinned(value: boolean) { pinned = value; },
    detach(restoreBounds = true) {
      clearInterval(timer);
      if (window.isDestroyed()) return;
      if (restoreBounds && collapsed) reveal();
      setWindowPinned(window, pinned);
    }
  };
}
