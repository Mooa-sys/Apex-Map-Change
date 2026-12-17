import type { BrowserWindow, Display, Rectangle } from 'electron';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createWidgetWindow } from '../src/main/widgetWindow';
import { COMPACT_SIZE, EDGE_PEEK_SIZE, WINDOW_SIZE, type DockEdge, type WindowLayout } from '../src/shared/windowConfig';

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
const full = { x: 0, y: 0, ...WINDOW_SIZE };
const insetX = WINDOW_SIZE.width - COMPACT_SIZE.width;
const insetY = WINDOW_SIZE.height - COMPACT_SIZE.height;
const centered = (size: { width: number; height: number }) => ({
  ...size, x: (workArea.width - size.width) / 2, y: (workArea.height - size.height) / 2
});

function setup(rounding = 0) {
  let bounds: Rectangle = centered(WINDOW_SIZE);
  let region: Rectangle = full;
  let cursor = { x: 960, y: 520 };
  let pinned = true;
  const layouts: WindowLayout[] = [];
  const window = {
    getBounds: () => bounds,
    getPosition: () => [bounds.x - rounding, bounds.y + rounding],
    setBounds: vi.fn((next: Rectangle) => {
      expect(next).toMatchObject(WINDOW_SIZE);
      bounds = next;
    }),
    setShape: vi.fn((rects: Rectangle[]) => {
      expect(rects.length).toBeLessThanOrEqual(1);
      region = rects[0] ?? full;
      expect(region.x).toBeGreaterThanOrEqual(0);
      expect(region.y).toBeGreaterThanOrEqual(0);
      expect(region.x + region.width).toBeLessThanOrEqual(bounds.width);
      expect(region.y + region.height).toBeLessThanOrEqual(bounds.height);
    }),
    setPosition: vi.fn(), setSize: vi.fn(),
    setResizable: vi.fn(), setMinimumSize: vi.fn(), setMaximumSize: vi.fn(),
    isAlwaysOnTop: () => pinned,
    setAlwaysOnTop: (value: boolean) => { pinned = value; },
    isDestroyed: vi.fn(() => false), isVisible: vi.fn(() => true), isMinimized: () => false,
    webContents: { send: (_channel: string, layout: WindowLayout) => layouts.push(layout) }
  };
  onTestFinished(() => {
    for (const resize of [window.setSize, window.setPosition, window.setResizable, window.setMinimumSize, window.setMaximumSize]) {
      expect(resize).not.toHaveBeenCalled();
    }
  });
  const widget = createWidgetWindow(window as unknown as BrowserWindow, {
    getCursorScreenPoint: () => cursor,
    getDisplayMatching: () => ({ workArea } as Display)
  });
  widget.initialize({
    ...WINDOW_SIZE, x: workArea.width - WINDOW_SIZE.width - 14, y: workArea.height - WINDOW_SIZE.height - 14
  });
  const last = () => layouts.at(-1)!;
  const visible = () => ({ ...region, x: bounds.x + region.x, y: bounds.y + region.y });
  function settle() {
    widget.finish(last().id);
    const { left, top, compact, peek } = last();
    expect(region).toEqual({
      x: left, y: top,
      width: peek ? EDGE_PEEK_SIZE : compact ? COMPACT_SIZE.width : WINDOW_SIZE.width,
      height: compact ? COMPACT_SIZE.height : WINDOW_SIZE.height
    });
  }
  function toggle(compact: boolean) {
    widget.setCompactMode(compact);
    settle();
  }
  function dragTo(x: number, y: number) {
    const home = visible();
    cursor = { x: home.x + 10, y: home.y + 10 };
    widget.startDrag();
    cursor = { x: x + 10, y: y + 10 };
    widget.moveDrag();
    expect(visible()).toEqual({ ...COMPACT_SIZE, x, y });
    widget.finishDrag();
    expect(last().duration).toBe(0);
    settle();
  }
  function dock(edge: DockEdge, y = 190) {
    toggle(true);
    dragTo(edge === 'left' ? 4 : workArea.width - COMPACT_SIZE.width - 4, y);
    return visible();
  }
  function hover(x: number, ms = 100) {
    cursor = { x, y: visible().y + 10 };
    vi.advanceTimersByTime(ms);
  }
  return { window, widget, last, settle, toggle, dock, hover, visible, dragTo };
}

describe('widget window', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each(['left', 'right'] as const)('retains the %s dock across expansion and another collapse', edge => {
    const { window, widget, last, toggle, dock, hover, visible, settle } = setup();
    const home = dock(edge);
    const frame = window.getBounds();
    const x = edge === 'left' ? 0 : workArea.width - EDGE_PEEK_SIZE;
    const left = edge === 'left' ? 0 : WINDOW_SIZE.width - EDGE_PEEK_SIZE;
    window.setBounds.mockClear();
    widget.setPinned(false);
    for (let cycle = 0; cycle < 2; cycle++) {
      expect(window.isAlwaysOnTop()).toBe(true);
      hover(960, 400);
      expect(last()).toMatchObject({ edge, compact: true, peek: true, left, top: 0 });
      const folding = last().id;
      // Crossing the outgoing surface must not start an unsolicited reversal.
      hover(home.x + 100);
      expect(last().id).toBe(folding);
      expect(visible()).toEqual(home);
      settle();
      expect(visible()).toEqual({ ...home, x, width: EDGE_PEEK_SIZE });
      expect(window.setShape).toHaveBeenLastCalledWith([{ x: left, y: 0, width: EDGE_PEEK_SIZE, height: home.height }]);
      if (cycle === 0) widget.reveal();
      else hover(x + 1);
      expect(last()).toMatchObject({ peek: false, left: edge === 'left' ? 0 : insetX, top: 0 });
      expect(visible()).toEqual(home);
      settle();
      toggle(false);
      expect(window.setShape).toHaveBeenLastCalledWith([]);
      expect(visible()).toEqual(frame);
      expect(window.getBounds()).toMatchObject({ ...WINDOW_SIZE, y: home.y });
      expect(window.isAlwaysOnTop()).toBe(false);
      if (cycle === 0) toggle(true);
    }
    expect(window.setBounds).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['left', 'right'] as const)('keeps the %s bottom corner fixed through a mid-slide reversal', edge => {
    const { window, widget, last, settle, dock, hover, visible } = setup();
    const y = workArea.height - COMPACT_SIZE.height;
    const home = dock(edge, y);
    const handleX = edge === 'left' ? 0 : workArea.width - 1;
    expect(last().top).toBe(insetY);
    window.setBounds.mockClear();
    window.setShape.mockClear();
    hover(960, 400);
    const stale = last().id;
    expect(last()).toMatchObject({ peek: true, top: insetY });
    hover(handleX);
    expect(last()).toMatchObject({ peek: false, top: insetY });
    widget.finish(stale);
    settle();
    expect(window.setShape).not.toHaveBeenCalled();
    expect(visible()).toEqual(home);
    hover(960, 400);
    settle();
    expect(visible()).toMatchObject({ y, width: EDGE_PEEK_SIZE });
    widget.setCompactMode(false);
    expect(visible()).toMatchObject({ ...WINDOW_SIZE, y: workArea.height - WINDOW_SIZE.height });
    settle();
    expect(window.setBounds).not.toHaveBeenCalled();
    widget.dispose();
  });

  it.each(['during', 'after'])('respects a drag %s expansion when shrinking again', timing => {
    const { window, widget, last, toggle, dock, visible } = setup();
    dock('left');
    widget.setCompactMode(false);
    if (timing === 'after') widget.finish(last().id);
    const center = centered(WINDOW_SIZE);
    window.setBounds(center);
    if (timing === 'during') widget.finish(last().id);
    toggle(true);
    expect(last()).toMatchObject({ edge: null, left: insetX / 2, top: insetY / 2 });
    vi.advanceTimersByTime(3000);
    expect(window.getBounds()).toEqual(center);
    expect(visible()).toEqual(centered(COMPACT_SIZE));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('detaches on a compact drag and ignores the previous docking animation completion', () => {
    const { widget, last, dock, hover, dragTo, visible } = setup();
    dock('right');
    hover(960, 400);
    const folding = last().id;
    const center = centered(COMPACT_SIZE);
    dragTo(center.x, center.y);
    expect(last()).toMatchObject({ edge: null, peek: false, left: insetX / 2, top: insetY / 2 });
    widget.finish(folding);
    hover(0, 2000);
    expect(visible()).toEqual(center);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not interpret the startup margin as a dock', () => {
    const { window, last, toggle, visible } = setup();
    toggle(true);
    vi.advanceTimersByTime(3000);
    expect(last()).toMatchObject({ edge: null, peek: false, left: insetX, top: insetY });
    expect(window.setShape).toHaveBeenCalledWith([{ x: insetX, y: insetY, ...COMPACT_SIZE }]);
    expect(visible().x).toBe(workArea.width - COMPACT_SIZE.width - 14);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not accumulate rounded native bounds after a drag at fractional scale', () => {
    const { window, widget, last, toggle, dock, visible } = setup(1);
    const home = dock('right');
    window.setBounds.mockClear();
    for (let i = 0; i < 4; i++) {
      toggle(false);
      toggle(true);
      expect(last()).toMatchObject({ left: insetX, top: 0, edge: 'right' });
      expect(visible()).toEqual(home);
    }
    expect(window.setBounds).not.toHaveBeenCalled();
    widget.dispose();
  });

  it('ignores late completions and preserves outgoing pixels during quick reversals', () => {
    const { window, widget, last, toggle, settle, visible } = setup();
    window.setBounds.mockClear();
    toggle(true);
    const compact = visible();
    widget.setCompactMode(false);
    expect(visible()).toEqual(window.getBounds());
    widget.setCompactMode(true);
    const stale = last().id;
    widget.setCompactMode(false);
    expect(last().id).toBeGreaterThan(stale);
    widget.finish(stale);
    expect(visible()).toEqual(window.getBounds());
    settle();
    widget.setCompactMode(true);
    expect(visible()).toEqual(window.getBounds());
    settle();
    vi.advanceTimersByTime(1000);
    expect(visible()).toEqual(compact);
    expect(window.setBounds).not.toHaveBeenCalled();
  });

  it('settles a suspended renderer and applies reduced motion or hidden layouts immediately', () => {
    const { window, widget, last, visible } = setup();
    widget.setCompactMode(true);
    expect(visible().width).toBe(WINDOW_SIZE.width);
    vi.advanceTimersByTime(last().duration + 200);
    expect(visible().width).toBe(COMPACT_SIZE.width);
    widget.setCompactMode(false);
    widget.setReducedMotion(true);
    expect(visible().width).toBe(WINDOW_SIZE.width);
    widget.setCompactMode(true);
    expect(last().duration).toBe(0);
    expect(visible().width).toBe(COMPACT_SIZE.width);
    widget.setReducedMotion(false);
    window.isVisible.mockReturnValue(false);
    widget.setCompactMode(false);
    expect(last().duration).toBe(0);
    expect(visible().width).toBe(WINDOW_SIZE.width);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels dock polling and pending layout work on destruction', () => {
    const { widget, window, last, dock, hover } = setup();
    dock('right');
    hover(960, 550);
    expect(last().peek).toBe(true);
    window.setShape.mockClear();
    window.isDestroyed.mockReturnValue(true);
    widget.dispose();
    widget.finish(last().id);
    vi.advanceTimersByTime(1000);
    expect(window.setShape).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
