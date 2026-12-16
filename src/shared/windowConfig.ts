import type { Point, Rectangle, Size } from 'electron';

export const WINDOW_SIZE = { width: 344, height: 230 } as const;
export const COMPACT_SIZE = { width: 252, height: 92 } as const;
export const DEFAULT_PINNED = true;
export const EDGE_PEEK_SIZE = 24;
const EDGE_SNAP_DISTANCE = 24;

export type DockEdge = 'left' | 'right';
export type WindowLayout = {
  id: number;
  compact: boolean;
  edge: DockEdge | null;
  peek: boolean;
  anchorX: number;
  anchorY: number;
  duration: number;
};

// Keep the same screen point stationary as the renderer grows or contracts.
export function resizeAnchor(from: Rectangle, to: Rectangle) {
  function fraction(distance: number, change: number) {
    return change ? Math.min(1, Math.max(0, distance / change)) : 0;
  }
  return {
    anchorX: fraction(from.x - to.x, to.width - from.width),
    anchorY: fraction(from.y - to.y, to.height - from.height)
  };
}

// Keep nearby edges fixed. Elsewhere, keep the same relative position on the display.
function resizeAxis(position: number, length: number, nextLength: number, origin: number, extent: number): number {
  const space = Math.max(0, extent - nextLength);
  const before = position - origin;
  const after = extent - length - before;
  let offset = before;
  if (after < before && after <= EDGE_SNAP_DISTANCE) {
    offset = space - after;
  } else if (before > EDGE_SNAP_DISTANCE) {
    offset = Math.round((before / (before + after)) * space);
  }
  return origin + Math.max(0, Math.min(space, offset));
}

export function resizeBounds(bounds: Rectangle, size: Size, area: Rectangle): Rectangle {
  return {
    ...size,
    x: resizeAxis(bounds.x, bounds.width, size.width, area.x, area.width),
    y: resizeAxis(bounds.y, bounds.height, size.height, area.y, area.height)
  };
}

export function getCompactPlacement(bounds: Rectangle, area: Rectangle): {
  bounds: Rectangle;
  edge: DockEdge | null;
} {
  const next = resizeBounds(bounds, COMPACT_SIZE, area);
  const right = area.x + area.width - next.width;
  if (next.x - area.x <= EDGE_SNAP_DISTANCE) {
    return { bounds: { ...next, x: area.x }, edge: 'left' };
  }
  if (right - next.x <= EDGE_SNAP_DISTANCE) {
    return { bounds: { ...next, x: right }, edge: 'right' };
  }
  return { bounds: next, edge: null };
}

export function getPeekBounds(bounds: Rectangle, edge: DockEdge): Rectangle {
  const x = edge === 'right' ? bounds.x + bounds.width - EDGE_PEEK_SIZE : bounds.x;
  return { ...bounds, x, width: EDGE_PEEK_SIZE };
}

export function isPointerOverDock(point: Point, bounds: Rectangle): boolean {
  return point.x >= bounds.x && point.x < bounds.x + bounds.width &&
    point.y >= bounds.y && point.y < bounds.y + bounds.height;
}
