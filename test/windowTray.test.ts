import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachWindowTray, hideToTray, showFromTray } from '../src/main/windowTray';

const api = vi.hoisted(() => ({
  app: { getAppPath: () => 'app', getLocale: () => 'zh-CN', quit: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
  Tray: vi.fn(),
  Menu: { buildFromTemplate: vi.fn((items: { click?: () => void }[]) => items) }
}));
vi.mock('electron', () => ({ default: api }));

function setup() {
  let opacity = 1;
  let visible = true;
  const reducedMotion = vi.fn(() => false);
  const window = Object.assign(new EventEmitter(), {
    isMinimized: vi.fn(() => false), isDestroyed: () => false, setSkipTaskbar: vi.fn(),
    isVisible: () => visible, getOpacity: () => opacity,
    setOpacity: vi.fn((value: number) => { opacity = value; }),
    setIgnoreMouseEvents: vi.fn(), restore: vi.fn(),
    show: vi.fn(() => { visible = true; }),
    hide: vi.fn(() => { visible = false; })
  });
  const tray = Object.assign(new EventEmitter(), {
    isDestroyed: vi.fn(() => false), destroy: vi.fn(), setToolTip: vi.fn(), setContextMenu: vi.fn()
  });
  api.nativeImage.createFromPath.mockReturnValue({ isEmpty: () => false, resize: () => 'icon' });
  api.Tray.mockImplementation(function () { return tray; });
  const reveal = vi.fn();
  const target = window as unknown as BrowserWindow;
  const attach = () => attachWindowTray(target, reveal, reducedMotion);
  const hide = () => hideToTray(target);
  const show = () => showFromTray(target, reveal);
  return { window, tray, reveal, attach, hide, show, reducedMotion };
}

describe('Windows system tray', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] }); });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('starts without taking focus, handles minimize, restores a docked widget and cleans up on close', () => {
    const { window, tray, reveal, attach, hide } = setup();
    attach();
    expect(api.nativeImage.createFromPath).toHaveBeenCalledWith(join('app', 'build', 'icon.png'));
    expect(window.setSkipTaskbar).toHaveBeenCalledWith(true);
    expect(window.show).not.toHaveBeenCalled();
    expect(hide()).toBe(true);
    window.isMinimized.mockReturnValue(true);
    window.emit('minimize');
    expect(window.hide).toHaveBeenCalledOnce();
    tray.emit('click');
    expect(window.restore).toHaveBeenCalledOnce();
    expect(reveal).toHaveBeenCalledOnce();
    expect(window.show).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(200);
    expect(window.getOpacity()).toBe(1);
    window.emit('closed');
    expect(tray.destroy).toHaveBeenCalledOnce();
    expect(hide()).toBe(false);
  });

  it('offers show, hide and quit on the tray menu', () => {
    const { window, attach } = setup();
    attach();
    const [show, hide, , quit] = api.Menu.buildFromTemplate.mock.calls[0][0];
    hide.click!();
    vi.advanceTimersByTime(200);
    show.click!();
    expect(window.hide).toHaveBeenCalledOnce();
    expect(window.show).toHaveBeenCalledOnce();
    expect(window.restore).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(api.app.quit).not.toHaveBeenCalled();
    quit.click!();
    expect(api.app.quit).toHaveBeenCalledOnce();
    window.emit('closed');
  });

  it('fades out only once, really hides, then fades in without a flash', () => {
    const { window, tray, attach, hide } = setup();
    attach();
    expect(hide()).toBe(true);
    vi.advanceTimersByTime(48);
    expect(window.getOpacity()).toBeGreaterThan(0);
    expect(window.getOpacity()).toBeLessThan(1);
    expect(window.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true);
    hide();
    vi.advanceTimersByTime(96);
    expect(window.isVisible()).toBe(false);
    expect(window.getOpacity()).toBe(0);
    expect(window.setOpacity.mock.invocationCallOrder.at(-1)!).toBeLessThan(window.hide.mock.invocationCallOrder[0]);
    hide();
    expect(window.hide).toHaveBeenCalledOnce();
    tray.emit('click');
    expect(window.isVisible()).toBe(true);
    expect(window.getOpacity()).toBe(0);
    expect(window.setOpacity.mock.invocationCallOrder.at(-1)!).toBeLessThan(window.show.mock.invocationCallOrder[0]);
    vi.advanceTimersByTime(48);
    expect(window.getOpacity()).toBeGreaterThan(0);
    expect(window.getOpacity()).toBeLessThan(1);
    vi.advanceTimersByTime(160);
    expect(window.getOpacity()).toBe(1);
    expect(window.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
    expect(vi.getTimerCount()).toBe(0);
    window.emit('closed');
  });

  it('reverses from the current opacity on a second launch or tray click', () => {
    const { window, tray, attach, hide, show } = setup();
    attach();
    hide();
    vi.advanceTimersByTime(48);
    const partial = window.getOpacity();
    show();
    expect(window.getOpacity()).toBe(partial);
    expect(window.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
    vi.advanceTimersByTime(32);
    const rising = window.getOpacity();
    expect(rising).toBeGreaterThan(partial);
    hide();
    expect(window.getOpacity()).toBe(rising);
    vi.advanceTimersByTime(16);
    expect(window.getOpacity()).toBeLessThan(rising);
    tray.emit('click');
    vi.advanceTimersByTime(300);
    expect(window.getOpacity()).toBe(1);
    expect(window.hide).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    window.emit('closed');
  });

  it('respects reduced motion at start and mid-transition', () => {
    const { window, attach, hide, show, reducedMotion } = setup();
    attach();
    hide();
    vi.advanceTimersByTime(32);
    reducedMotion.mockReturnValue(true);
    vi.advanceTimersByTime(16);
    expect(window.isVisible()).toBe(false);
    show();
    expect(window.getOpacity()).toBe(1);
    expect(window.isVisible()).toBe(true);
    hide();
    expect(window.isVisible()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    window.emit('closed');
  });

  it('cancels unfinished transitions when closed', () => {
    const { window, attach, hide } = setup();
    attach();
    hide();
    vi.advanceTimersByTime(32);
    window.emit('closed');
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(200);
    expect(window.hide).not.toHaveBeenCalled();
  });

  it('keeps the taskbar when tray setup fails', () => {
    const { window, tray, attach, hide, show } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    tray.setContextMenu.mockImplementation(() => { throw new Error('tray unavailable'); });
    attach();
    expect(window.setSkipTaskbar).not.toHaveBeenCalledWith(true);
    expect(tray.destroy).toHaveBeenCalledOnce();
    expect(hide()).toBe(false);
    expect(window.hide).not.toHaveBeenCalled();
    show();
    expect(window.show).toHaveBeenCalledOnce();
  });

  it('restores the taskbar if the tray becomes unavailable', () => {
    const { window, tray, attach, hide } = setup();
    attach();
    hide();
    vi.advanceTimersByTime(32);
    tray.isDestroyed.mockReturnValue(true);
    vi.advanceTimersByTime(100);
    expect(window.getOpacity()).toBe(1);
    expect(window.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false);
    expect(hide()).toBe(false);
    expect(window.setSkipTaskbar).toHaveBeenLastCalledWith(false);
    expect(window.hide).not.toHaveBeenCalled();
    window.emit('closed');
    expect(tray.destroy).not.toHaveBeenCalled();
  });
});
