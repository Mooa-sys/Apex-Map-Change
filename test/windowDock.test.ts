import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Point, Rectangle } from 'electron';
import { attachDock, setWindowPinned } from '../src/main/windowDock';
import { COMPACT_SIZE, EDGE_PEEK_SIZE, type DockEdge } from '../src/shared/windowConfig';

function setup(edge: DockEdge, pinned = false) {
  const anchor = { ...COMPACT_SIZE, x: edge === 'right' ? -COMPACT_SIZE.width : -1920, y: 84 };
  let bounds: Rectangle = { ...anchor };
  let point: Point | null = null;
  let top = pinned;
  const window = {
    getBounds: () => bounds,
    isMinimized: vi.fn(() => false),
    isDestroyed: vi.fn(() => false),
    isAlwaysOnTop: () => top,
    setAlwaysOnTop: (value: boolean) => { top = value; }
  };
  const resize = vi.fn((next: Rectangle, _edge: DockEdge | null) => { bounds = next; });
  const dock = attachDock(window, anchor, edge, () => point, resize);
  const move = (x: number, duration = 600) => {
    point = { x, y: 120 };
    vi.advanceTimersByTime(duration);
  };
  return { window, anchor, dock, resize, move };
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
    const { window, anchor, dock, move } = setup(edge);
    const x = edge === 'left' ? -1920 : -EDGE_PEEK_SIZE;
    expect(window.isAlwaysOnTop()).toBe(true);
    for (let i = 0; i < 3; i++) {
      move(-960);
      expect(window.getBounds()).toEqual({ ...anchor, x, width: EDGE_PEEK_SIZE });
      move(anchor.x + 100);
      expect(window.getBounds().width).toBe(EDGE_PEEK_SIZE);
      move(x + 1, 100);
      expect(window.getBounds()).toEqual(anchor);
      expect(window.isAlwaysOnTop()).toBe(true);
    }
    dock.detach();
    move(-960);
    expect(window.getBounds()).toEqual(anchor);
    expect(window.isAlwaysOnTop()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets a click or taskbar activation reveal the panel with the cursor elsewhere', () => {
    const { window, anchor, dock, resize, move } = setup('right', true);
    move(100);
    dock.reveal();
    dock.reveal();
    move(100, 950);
    expect(window.getBounds()).toEqual(anchor);
    expect(resize).toHaveBeenCalledTimes(2);
    move(-10);
    move(100, 200);
    move(-10);
    expect(resize).toHaveBeenCalledTimes(2);
    move(100);
    dock.detach();
    expect(window.getBounds()).toEqual(anchor);
    expect(window.isAlwaysOnTop()).toBe(true);
  });

  it('ignores a brief pass over the handle but accepts a click immediately', () => {
    const { window, anchor, dock, move } = setup('right');
    move(-960);
    move(-10, 50);
    move(-960, 100);
    expect(window.getBounds().width).toBe(EDGE_PEEK_SIZE);
    move(-10, 50);
    dock.reveal();
    expect(window.getBounds()).toEqual(anchor);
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
