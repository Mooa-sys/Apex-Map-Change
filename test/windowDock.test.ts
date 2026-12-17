import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Point, Rectangle } from 'electron';
import { attachDock, setWindowPinned } from '../src/main/windowDock';
import { COMPACT_SIZE, EDGE_PEEK_SIZE, WINDOW_SIZE, type DockEdge } from '../src/shared/windowConfig';

function setup(edge: DockEdge, pinned = false) {
  const anchor = { ...COMPACT_SIZE, x: edge === 'right' ? -COMPACT_SIZE.width : -1920, y: 84 };
  const host = { ...WINDOW_SIZE, x: edge === 'right' ? -WINDOW_SIZE.width : -1920, y: anchor.y };
  let point: Point | null = null;
  let top = pinned;
  const window = {
    getBounds: vi.fn(() => host),
    isMinimized: vi.fn(() => false),
    isDestroyed: vi.fn(() => false),
    isAlwaysOnTop: () => top,
    setAlwaysOnTop: (value: boolean) => { top = value; }
  };
  const resize = vi.fn<(next: Rectangle, peek: DockEdge | null) => void>();
  const dock = attachDock(window, anchor, edge, () => point, resize);
  const move = (x: number, duration = 600, y = 120) => {
    point = { x, y };
    vi.advanceTimersByTime(duration);
  };
  return { window, anchor, host, dock, resize, move };
}

describe('edge dock', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.runIf(process.platform === 'win32')('retries a failed native pin and still allows turning it off', () => {
    let top = false;
    const window = {
      isAlwaysOnTop: () => top,
      setAlwaysOnTop: vi.fn((value: boolean, level?: string) => { top = value && level === 'pop-up-menu'; })
    };
    setWindowPinned(window, true);
    expect(top).toBe(true);
    expect(window.setAlwaysOnTop).toHaveBeenCalledTimes(2);
    setWindowPinned(window, false);
    expect(top).toBe(false);
    expect(window.setAlwaysOnTop).toHaveBeenCalledTimes(3);
  });

  it.each(['left', 'right'] as const)('keeps only the %s handle on top and reveals repeatedly', edge => {
    const { window, anchor, dock, resize, move } = setup(edge);
    const x = edge === 'left' ? -1920 : -EDGE_PEEK_SIZE;
    expect(window.isAlwaysOnTop()).toBe(true);
    for (let i = 0; i < 3; i++) {
      move(-960);
      expect(resize).toHaveBeenLastCalledWith({ ...anchor, x, width: EDGE_PEEK_SIZE }, edge);
      move(anchor.x + 100);
      expect(resize).toHaveBeenCalledTimes(i * 2 + 1);
      move(x + 1, 100);
      expect(resize).toHaveBeenLastCalledWith(anchor, null);
      expect(window.isAlwaysOnTop()).toBe(true);
    }
    dock.detach();
    move(-960);
    expect(resize).toHaveBeenCalledTimes(6);
    expect(window.isAlwaysOnTop()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['left', 'right'] as const)('ignores the transparent host around the %s dock', edge => {
    const { window, anchor, host, dock, resize, move } = setup(edge);
    const insideHostOnly = edge === 'left' ? host.x + host.width - 1 : host.x;
    const handleX = edge === 'left' ? host.x : host.x + host.width - 1;
    move(insideHostOnly);
    expect(resize).toHaveBeenCalledTimes(1);
    expect(resize).toHaveBeenLastCalledWith(expect.objectContaining({ width: EDGE_PEEK_SIZE }), edge);
    move(handleX, 150, anchor.y + anchor.height);
    move(anchor.x + 120, 150);
    expect(resize).toHaveBeenCalledTimes(1);
    move(handleX, 100, anchor.y + anchor.height - 1);
    expect(resize).toHaveBeenLastCalledWith(anchor, null);
    expect(window.getBounds).not.toHaveBeenCalled();
    dock.detach();
  });

  it('lets a click or taskbar activation reveal the panel with the cursor elsewhere', () => {
    const { window, anchor, dock, resize, move } = setup('right', true);
    move(100);
    dock.reveal();
    dock.reveal();
    move(100, 950);
    expect(resize).toHaveBeenLastCalledWith(anchor, null);
    expect(resize).toHaveBeenCalledTimes(2);
    move(-10);
    move(100, 200);
    move(-10);
    expect(resize).toHaveBeenCalledTimes(2);
    move(100);
    dock.detach();
    expect(resize).toHaveBeenLastCalledWith(anchor, null);
    expect(window.isAlwaysOnTop()).toBe(true);
  });

  it('ignores a brief pass over the handle but accepts a click immediately', () => {
    const { anchor, dock, resize, move } = setup('right');
    move(-960);
    move(-10, 50);
    move(-960, 100);
    expect(resize).toHaveBeenCalledTimes(1);
    expect(resize).toHaveBeenLastCalledWith(expect.objectContaining({ width: EDGE_PEEK_SIZE }), 'right');
    move(-10, 50);
    dock.reveal();
    expect(resize).toHaveBeenLastCalledWith(anchor, null);
    dock.detach();
  });

  it('pauses while dragging or minimized, then restores the latest pin preference', () => {
    const { window, dock, resize, move } = setup('left', true);
    vi.advanceTimersByTime(2000);
    window.isMinimized.mockReturnValue(true);
    move(10);
    expect(resize).not.toHaveBeenCalled();
    dock.setPinned(false);
    expect(window.isAlwaysOnTop()).toBe(true);
    dock.detach();
    expect(window.isAlwaysOnTop()).toBe(false);
  });

  it('stops the timer when closed without resizing a destroyed window', () => {
    const { window, dock, resize, move } = setup('left');
    move(80);
    window.isDestroyed.mockReturnValue(true);
    dock.detach();
    expect(resize).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
