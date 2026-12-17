import type { BrowserWindow, Point, Rectangle, Screen } from 'electron';
import {
  COMPACT_SIZE, WINDOW_SIZE, getCompactPlacement, resizeBounds,
  type DockEdge, type WindowLayout
} from '../shared/windowConfig';
import { attachDock, setWindowPinned } from './windowDock';

const full: Rectangle = { x: 0, y: 0, ...WINDOW_SIZE };

function envelope(a: Rectangle, b: Rectangle): Rectangle {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x, y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y
  };
}

export function createWidgetWindow(window: BrowserWindow, screen: Pick<Screen, 'getCursorScreenPoint' | 'getDisplayMatching'>) {
  let compact = false;
  let edge: DockEdge | null = null;
  let dock: ReturnType<typeof attachDock> | undefined;
  let drag: { cursor: Point; origin: Rectangle; destination?: Rectangle } | undefined;
  let compactHome: Rectangle | undefined;
  let reducedMotion = false;
  let revision = 0;
  let pending: { id: number; target: Rectangle; timeout: NodeJS.Timeout } | undefined;

  // The transparent HWND stays at full size. Resizing it can discard a composed
  // frame on Windows. Only its native drawing/hit region changes between modes.
  let frame = full;
  let position = window.getPosition();
  let region = full;

  // setPosition reuses a rounded getBounds() size, growing the transparent
  // host by a pixel on repeated moves at 125%. Always supply the fixed size.
  function moveFrame(bounds: Rectangle, force = false) {
    if (force || frame.x !== bounds.x || frame.y !== bounds.y) window.setBounds(bounds, false);
    frame = bounds;
    // At fractional DPI getPosition can differ from the requested position.
    position = window.getPosition();
  }

  function clip(rect: Rectangle) {
    if (region.x === rect.x && region.y === rect.y &&
        region.width === rect.width && region.height === rect.height) return;
    region = rect;
    window.setShape(rect.width === full.width && rect.height === full.height ? [] : [rect]);
  }

  function cancelPending() {
    clearTimeout(pending?.timeout);
    pending = undefined;
  }

  function finish(id: number) {
    if (pending?.id !== id || window.isDestroyed()) return;
    clip(pending.target);
    cancelPending();
  }

  function transition(next: Rectangle, peek: boolean, ms: number) {
    cancelPending();
    const duration = reducedMotion || !window.isVisible() ? 0 : ms;
    const id = ++revision;
    const target = { ...next, x: next.x - frame.x, y: next.y - frame.y };
    const layout: WindowLayout = {
      id, compact, edge, peek, duration, left: target.x, top: target.y
    };
    if (duration) {
      // Preserve outgoing pixels on shrink, including interrupted transitions.
      clip(envelope(region, target));
      pending = { id, target, timeout: setTimeout(() => finish(id), duration + 200) };
    } else {
      clip(target);
    }
    window.webContents.send('window:layout', layout);
  }

  function stopDocking() {
    const previous = dock;
    dock = undefined;
    previous?.detach(false);
  }

  function startDocking() {
    if (!edge || !compactHome) return;
    dock = attachDock(window, compactHome, edge,
      () => drag || !window.isVisible() ? null : screen.getCursorScreenPoint(),
      (bounds, peek) => transition(bounds, !!peek, peek ? 180 : 200)
    );
  }

  function setCompactMode(value: boolean) {
    if (value === compact) return;
    if (drag) finishDrag();
    compact = value;
    if (!compact) {
      stopDocking();
      transition(frame, false, 235);
      return;
    }

    const [x, y] = window.getPosition();
    if (x !== position[0] || y !== position[1]) {
      // The user moved the full card using its native drag surface.
      frame = { x, y, ...WINDOW_SIZE };
      const { workArea } = screen.getDisplayMatching(frame);
      const placement = getCompactPlacement(frame, workArea);
      edge = placement.edge;
      compactHome = placement.bounds;
      // Fit a snapped card inside the host even after a drag partly off-screen.
      moveFrame({
        ...WINDOW_SIZE,
        x: Math.max(compactHome.x + COMPACT_SIZE.width - frame.width, Math.min(x, compactHome.x)),
        y: Math.max(compactHome.y + COMPACT_SIZE.height - frame.height, Math.min(y, compactHome.y))
      });
    } else if (!compactHome) {
      // The default 14px desktop margin is not a deliberate dock.
      compactHome = resizeBounds(frame, COMPACT_SIZE, screen.getDisplayMatching(frame).workArea);
    }
    transition(compactHome, false, 205);
    startDocking();
  }

  function startDrag() {
    if (!compact || !compactHome) return;
    drag = { cursor: screen.getCursorScreenPoint(), origin: compactHome };
  }

  function moveDrag() {
    if (!drag) return;
    const cursor = screen.getCursorScreenPoint();
    const dx = cursor.x - drag.cursor.x;
    const dy = cursor.y - drag.cursor.y;
    if (!drag.destination) {
      if (Math.hypot(dx, dy) < 3) return;
      stopDocking();
      edge = null;
      if (pending) transition(drag.origin, false, 0);
    }
    drag.destination = { ...drag.origin, x: drag.origin.x + dx, y: drag.origin.y + dy };
    window.setBounds({ ...WINDOW_SIZE, x: frame.x + dx, y: frame.y + dy }, false);
  }

  function finishDrag() {
    const current = drag?.destination;
    drag = undefined;
    if (!current) return;
    const { workArea } = screen.getDisplayMatching(current);
    const placement = getCompactPlacement(current, workArea);
    edge = placement.edge;
    compactHome = placement.bounds;
    const expanded = resizeBounds(compactHome, WINDOW_SIZE, workArea);
    if (edge) {
      expanded.y = Math.max(workArea.y, Math.min(compactHome.y, workArea.y + workArea.height - expanded.height));
    }
    // The host moved during the drag, independently of its original logical frame.
    moveFrame(expanded, true);
    transition(compactHome, false, 0);
    startDocking();
  }

  return {
    initialize: (bounds: Rectangle) => moveFrame(bounds, true),
    setCompactMode, startDrag, moveDrag, finishDrag, finish,
    reveal() { dock?.reveal(); },
    setPinned(value: boolean) {
      if (dock) dock.setPinned(value);
      else setWindowPinned(window, value);
    },
    reducedMotion: () => reducedMotion,
    setReducedMotion(value: boolean) {
      reducedMotion = value;
      if (value && pending) finish(pending.id);
    },
    dispose() {
      cancelPending();
      stopDocking();
    }
  };
}
