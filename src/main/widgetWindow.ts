import type { BrowserWindow, Point, Rectangle, Screen } from 'electron';
import {
  COMPACT_SIZE, WINDOW_SIZE, getCompactPlacement, resizeAnchor, resizeBounds,
  type DockEdge, type WindowLayout
} from '../shared/windowConfig';
import { attachDock, setWindowPinned } from './windowDock';

function setBounds(window: BrowserWindow, bounds: Rectangle) {
  window.setResizable(true);
  window.setMinimumSize(1, 1);
  window.setMaximumSize(10_000, 10_000);
  window.setBounds(bounds, false);
  window.setMinimumSize(bounds.width, bounds.height);
  window.setMaximumSize(bounds.width, bounds.height);
  window.setResizable(false);
}

export function createWidgetWindow(window: BrowserWindow, screen: Pick<Screen, 'getCursorScreenPoint' | 'getDisplayMatching'>) {
  let compact = false;
  let edge: DockEdge | null = null;
  let dock: ReturnType<typeof attachDock> | undefined;
  let drag: { cursor: Point; origin: Rectangle; moved: boolean } | undefined;
  let compactHome: Rectangle | undefined;
  let reducedMotion = false;
  let revision = 0;
  let pending: { id: number; target: Rectangle; timeout: NodeJS.Timeout } | undefined;

  // Keep logical coordinates separate from rounded Windows bounds and the temporary
  // animation surface. Never calculate the next layout from a half-finished animation.
  let frame = window.getBounds();
  let position = window.getPosition();
  let target = frame;

  function remember(bounds: Rectangle) {
    frame = bounds;
    position = window.getPosition();
  }

  function place(bounds: Rectangle) {
    if (frame.width === bounds.width && frame.height === bounds.height) {
      if (frame.x !== bounds.x || frame.y !== bounds.y) window.setPosition(bounds.x, bounds.y, false);
    } else {
      setBounds(window, bounds);
    }
    remember(bounds);
  }

  function cancelPending() {
    clearTimeout(pending?.timeout);
    pending = undefined;
  }

  function finish(id: number) {
    if (pending?.id !== id || window.isDestroyed()) return;
    const next = pending.target;
    cancelPending();
    // During expansion a native drag may already have moved the new frame.
    if (frame !== next) place(next);
  }

  function ready(id: number) {
    if (pending?.id !== id) return;
    // Grow once at the start. When shrinking, leave room for the outgoing pixels.
    if (pending.target.width > frame.width) place(pending.target);
  }

  function transition(next: Rectangle, peek: boolean, ms: number) {
    cancelPending();
    const duration = reducedMotion || !window.isVisible() ? 0 : ms;
    const id = ++revision;
    const layout: WindowLayout = {
      id, compact, edge, peek, duration, ...resizeAnchor(target, next)
    };
    target = next;
    if (duration) {
      // A suspended renderer must never leave an invisible window over other apps.
      pending = { id, target, timeout: setTimeout(() => finish(id), duration + 160) };
    } else {
      place(next);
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
    const [x, y] = window.getPosition();
    const moved = x !== position[0] || y !== position[1];
    const current = moved ? { ...frame, x, y } : target;
    if (moved) {
      remember(current);
      target = current;
    }
    const { workArea } = screen.getDisplayMatching(current);
    drag = undefined;
    compact = value;
    if (!compact) {
      // Expand the card without losing its docking intent or the exact return position.
      stopDocking();
      const base = compactHome ?? current;
      const expanded = resizeBounds(base, WINDOW_SIZE, workArea);
      if (edge) {
        // Keep the top of a docked card level unless the work area ends sooner.
        expanded.y = Math.max(workArea.y, Math.min(base.y, workArea.y + workArea.height - expanded.height));
      }
      transition(expanded, false, 235);
      return;
    }

    if (moved) {
      const placement = getCompactPlacement(current, workArea);
      edge = placement.edge;
      compactHome = placement.bounds;
    } else if (!compactHome) {
      // The default 14px desktop margin is not a deliberate dock.
      compactHome = resizeBounds(current, COMPACT_SIZE, workArea);
    }
    transition(compactHome, false, 205);
    startDocking();
  }

  function startDrag() {
    if (!compact || !compactHome) return;
    drag = { cursor: screen.getCursorScreenPoint(), origin: compactHome, moved: false };
  }

  function moveDrag() {
    if (!drag) return;
    const cursor = screen.getCursorScreenPoint();
    const dx = cursor.x - drag.cursor.x;
    const dy = cursor.y - drag.cursor.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 3) return;
      stopDocking();
      edge = null;
      if (pending) transition(drag.origin, false, 0);
      drag.moved = true;
    }
    window.setPosition(drag.origin.x + dx, drag.origin.y + dy, false);
  }

  function finishDrag() {
    const moved = drag?.moved;
    drag = undefined;
    if (!moved) return;
    const current = window.getBounds();
    const placement = getCompactPlacement(current, screen.getDisplayMatching(current).workArea);
    edge = placement.edge;
    compactHome = placement.bounds;
    remember(current);
    transition(compactHome, false, 0);
    startDocking();
  }

  return {
    initialize(bounds: Rectangle) {
      window.setPosition(bounds.x, bounds.y, false);
      remember(bounds);
      target = bounds;
    },
    setCompactMode, startDrag, moveDrag, finishDrag, ready, finish,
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
