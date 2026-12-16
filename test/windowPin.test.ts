import { afterEach, expect, it, vi } from 'vitest';
import type { ApexMapApi } from '../src/preload';
import { DEFAULT_PINNED } from '../src/shared/windowConfig';

const bridge = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn<(name: string, api: ApexMapApi) => void>(),
  invoke: vi.fn(async (_channel: string, _pinned: boolean) => {})
}));
vi.mock('electron', () => ({ default: { contextBridge: bridge, ipcRenderer: bridge } }));

async function launch() {
  vi.resetModules();
  await import('../src/preload');
  return bridge.exposeInMainWorld.mock.calls.at(-1)![1];
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('starts pinned, restores an explicit opt-out and remembers re-enabling the switch', async () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value)
  });

  const first = await launch();
  expect(DEFAULT_PINNED).toBe(true);
  expect(first.initialPinned).toBe(true);
  await first.setAlwaysOnTop(false);
  expect(bridge.invoke).toHaveBeenCalledWith('window:always-on-top', false);

  bridge.invoke.mockClear();
  const restarted = await launch();
  expect(restarted.initialPinned).toBe(false);
  expect(bridge.invoke).toHaveBeenCalledWith('window:always-on-top', false);
  await restarted.setAlwaysOnTop(true);
  expect(bridge.invoke).toHaveBeenLastCalledWith('window:always-on-top', true);
  expect((await launch()).initialPinned).toBe(true);
});
