import { describe, expect, it } from 'vitest';
import {
  COMPACT_SIZE,
  EDGE_PEEK_SIZE,
  WINDOW_SIZE,
  getCompactPlacement,
  getPeekBounds,
  isPointerOverDock,
  resizeBounds
} from '../src/shared/windowConfig';

const area = { x: -1920, y: 40, width: 1920, height: 1040 };
const right = area.x + area.width;
const bottom = area.y + area.height;

describe('widget position', () => {
  it('keeps the default margin when changing modes, even on a secondary display', () => {
    const start = {
      ...WINDOW_SIZE,
      x: right - WINDOW_SIZE.width - 14,
      y: bottom - WINDOW_SIZE.height - 14
    };
    const compact = resizeBounds(start, COMPACT_SIZE, area);
    expect(compact).toEqual({
      ...COMPACT_SIZE,
      x: right - COMPACT_SIZE.width - 14,
      y: bottom - COMPACT_SIZE.height - 14
    });
    expect(resizeBounds(compact, WINDOW_SIZE, area)).toEqual(start);
  });

  it('keeps a centered widget centered and fits an expanded widget inside the work area', () => {
    const x = area.x + Math.round((area.width - WINDOW_SIZE.width) / 2);
    const y = area.y + Math.round((area.height - WINDOW_SIZE.height) / 2);
    const compact = resizeBounds({ ...WINDOW_SIZE, x, y }, COMPACT_SIZE, area);
    expect(Math.abs(compact.x + compact.width / 2 - (area.x + area.width / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(compact.y + compact.height / 2 - (area.y + area.height / 2))).toBeLessThanOrEqual(1);
    const outside = { ...COMPACT_SIZE, x: area.x - 40, y: bottom - 5 };
    expect(resizeBounds(outside, WINDOW_SIZE, area)).toEqual({
      ...WINDOW_SIZE, x: area.x, y: bottom - WINDOW_SIZE.height
    });
  });

  it('snaps only near the horizontal edges and keeps the handle clear of the taskbar', () => {
    const drag = { ...COMPACT_SIZE, x: area.x + 12, y: area.y - 50 };
    expect(getCompactPlacement(drag, area)).toEqual({
      edge: 'left', bounds: { ...COMPACT_SIZE, x: area.x, y: area.y }
    });
    expect(getCompactPlacement({ ...drag, x: right - COMPACT_SIZE.width - 10 }, area)).toEqual({
      edge: 'right', bounds: { ...COMPACT_SIZE, x: right - COMPACT_SIZE.width, y: area.y }
    });
    expect(getCompactPlacement({ ...drag, x: area.x + 90 }, area).edge).toBeNull();
  });

  it('reveals a hidden dock only over its visible strip', () => {
    const bounds = { ...COMPACT_SIZE, x: 0, y: 0 };
    const hit = (x: number, y = 0) => ({ x, y });
    const left = getPeekBounds(bounds, 'left');
    const right = getPeekBounds(bounds, 'right');
    expect(isPointerOverDock(hit(EDGE_PEEK_SIZE - 1), left)).toBe(true);
    expect(isPointerOverDock(hit(EDGE_PEEK_SIZE), left)).toBe(false);
    expect(isPointerOverDock(hit(bounds.width - EDGE_PEEK_SIZE), right)).toBe(true);
    expect(isPointerOverDock(hit(bounds.width - EDGE_PEEK_SIZE - 1), right)).toBe(false);
    expect(isPointerOverDock(hit(0, bounds.height), left)).toBe(false);
    expect(isPointerOverDock(hit(100, 50), bounds)).toBe(true);
  });
});
