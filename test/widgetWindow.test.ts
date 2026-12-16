import type { BrowserWindow, Display, Rectangle } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWidgetWindow } from '../src/main/widgetWindow';
import { COMPACT_SIZE, EDGE_PEEK_SIZE, WINDOW_SIZE, type DockEdge, type WindowLayout } from '../src/shared/windowConfig';

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
const centered = (size: { width: number; height: number }) => ({
  ...size, x: (workArea.width - size.width) / 2, y: (workArea.height - size.height) / 2
});

function setup() {
  let bounds: Rectangle = centered(WINDOW_SIZE);
  let cursor = { x: 960, y: 520 };
  let pinned = true;
  const layouts: WindowLayout[] = [];
  const window = {
    getBounds: () => bounds,
    getPosition: () => [bounds.x, bounds.y],
    setPosition: (x: number, y: number) => { bounds = { ...bounds, x, y }; },
    setBounds: vi.fn((next: Rectangle) => { bounds = next; }),
    setResizable: vi.fn(), setMinimumSize: vi.fn(), setMaximumSize: vi.fn(),
    isAlwaysOnTop: () => pinned,
    setAlwaysOnTop: (value: boolean) => { pinned = value; },
    isDestroyed: vi.fn(() => false), isVisible: vi.fn(() => true), isMinimized: () => false,
    webContents: { send: (_channel: string, layout: WindowLayout) => layouts.push(layout) }
  };
  const widget = createWidgetWindow(window as unknown as BrowserWindow, {
    getCursorScreenPoint: () => cursor,
    getDisplayMatching: () => ({ workArea } as Display)
  });
  widget.initialize({
    ...WINDOW_SIZE, x: workArea.width - WINDOW_SIZE.width - 14, y: workArea.height - WINDOW_SIZE.height - 14
  });
  const last = () => layouts.at(-1)!;
  function settle() {
    widget.ready(last().id);
    widget.finish(last().id);
  }
  function toggle(compact: boolean) {
    widget.setCompactMode(compact);
    settle();
  }
  function dock(edge: DockEdge) {
    toggle(true);
    cursor = { x: bounds.x + 10, y: bounds.y + 10 };
    widget.startDrag();
    cursor = { x: edge === 'left' ? 14 : workArea.width - COMPACT_SIZE.width + 6, y: 200 };
    widget.moveDrag();
    widget.finishDrag();
    return bounds;
  }
  function hover(x: number, ms = 100) {
    cursor = { x, y: 200 };
    vi.advanceTimersByTime(ms);
  }
  return { window, widget, last, settle, toggle, dock, hover };
}

describe('widget window', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each(['left', 'right'] as const)('retains the %s dock across expansion and another collapse', edge => {
    const { window, widget, last, toggle, dock, hover } = setup();
    const home = dock(edge);
    const x = edge === 'left' ? 0 : workArea.width - EDGE_PEEK_SIZE;
    widget.setPinned(false);
    for (let cycle = 0; cycle < 2; cycle++) {
      expect(window.isAlwaysOnTop()).toBe(true);
      hover(960, 550);
      expect(last()).toMatchObject({ edge, compact: true, peek: true, anchorX: edge === 'left' ? 0 : 1 });
      widget.ready(last().id);
      expect(window.getBounds()).toEqual(home);
      widget.finish(last().id);
      expect(window.getBounds()).toEqual({ ...home, x, width: EDGE_PEEK_SIZE });
      if (cycle === 0) widget.reveal();
      else hover(x + 1);
      expect(last().peek).toBe(false);
      widget.ready(last().id);
      expect(window.getBounds()).toEqual(home);
      widget.finish(last().id);
      toggle(false);
      expect(window.getBounds()).toMatchObject({ ...WINDOW_SIZE, y: home.y });
      expect(window.isAlwaysOnTop()).toBe(false);
      if (cycle === 0) toggle(true);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['during', 'after'])('respects a drag %s expansion when shrinking again', timing => {
    const { window, widget, last, toggle, dock } = setup();
    dock('left');
    widget.setCompactMode(false);
    widget.ready(last().id);
    if (timing === 'after') widget.finish(last().id);
    const center = centered(WINDOW_SIZE);
    window.setPosition(center.x, center.y);
    if (timing === 'during') widget.finish(last().id);
    toggle(true);
    expect(last()).toMatchObject({ edge: null, anchorX: 0.5, anchorY: 0.5 });
    vi.advanceTimersByTime(3000);
    expect(window.getBounds()).toEqual(centered(COMPACT_SIZE));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not interpret the startup margin as a dock', () => {
    const { window, last, toggle } = setup();
    toggle(true);
    vi.advanceTimersByTime(3000);
    expect(last()).toMatchObject({ edge: null, peek: false, anchorX: 1, anchorY: 1 });
    expect(window.getBounds().x).toBe(workArea.width - COMPACT_SIZE.width - 14);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores late ready and finish messages after a quick reversal', () => {
    const { window, widget, last, toggle, settle } = setup();
    toggle(true);
    const compact = window.getBounds();
    widget.setCompactMode(false);
    const stale = last().id;
    widget.setCompactMode(true);
    expect(last().id).toBeGreaterThan(stale);
    widget.ready(stale);
    widget.finish(stale);
    expect(window.getBounds()).toEqual(compact);
    settle();
    vi.advanceTimersByTime(1000);
    expect(window.getBounds()).toEqual(compact);
  });

  it('settles a suspended renderer and applies reduced motion or hidden layouts immediately', () => {
    const { window, widget, last } = setup();
    widget.setCompactMode(true);
    expect(window.getBounds().width).toBe(WINDOW_SIZE.width);
    vi.advanceTimersByTime(last().duration + 200);
    expect(window.getBounds().width).toBe(COMPACT_SIZE.width);
    widget.setCompactMode(false);
    widget.setReducedMotion(true);
    expect(window.getBounds().width).toBe(WINDOW_SIZE.width);
    widget.setCompactMode(true);
    expect(last().duration).toBe(0);
    expect(window.getBounds().width).toBe(COMPACT_SIZE.width);
    widget.setReducedMotion(false);
    window.isVisible.mockReturnValue(false);
    widget.setCompactMode(false);
    expect(last().duration).toBe(0);
    expect(window.getBounds().width).toBe(WINDOW_SIZE.width);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels dock polling and pending layout work on destruction', () => {
    const { widget, window, last, dock, hover } = setup();
    dock('right');
    hover(960, 550);
    expect(last().peek).toBe(true);
    window.setBounds.mockClear();
    window.isDestroyed.mockReturnValue(true);
    widget.dispose();
    widget.ready(last().id);
    widget.finish(last().id);
    vi.advanceTimersByTime(1000);
    expect(window.setBounds).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
