import electron from 'electron';
import type { RotationResponse } from '../shared/mapRotation';
import type { RankedStatsResponse } from '../shared/rankedStats';
import type { UpdateCheck } from '../shared/appUpdate';
import { DEFAULT_PINNED, type WindowLayout } from '../shared/windowConfig';

const { contextBridge, ipcRenderer } = electron;
const PIN_KEY = 'apex-map-pinned';

// Restore the user's choice before the first paint. Docking changes only the native window.
const savedPin = localStorage.getItem(PIN_KEY);
const initialPinned = savedPin === 'true' || savedPin === 'false' ? savedPin === 'true' : DEFAULT_PINNED;
if (initialPinned !== DEFAULT_PINNED) void ipcRenderer.invoke('window:always-on-top', initialPinned);

const api = {
  getMapRotation: (force = false): Promise<RotationResponse> =>
    ipcRenderer.invoke('map-rotation:get', force),
  getRankedStats: (force = false): Promise<RankedStatsResponse> =>
    ipcRenderer.invoke('ranked-stats:get', force),
  checkForUpdate: (): Promise<UpdateCheck> => ipcRenderer.invoke('update:check'),
  installUpdate: (release: string): Promise<boolean> => ipcRenderer.invoke('update:install', release),
  onUpdateProgress: (callback: (percent: number) => void): (() => void) => {
    const listener = (_event: electron.IpcRendererEvent, percent: number) => callback(percent);
    ipcRenderer.on('update:progress', listener);
    return () => ipcRenderer.removeListener('update:progress', listener);
  },
  minimize: (): Promise<void> => ipcRenderer.invoke('window:minimize'),
  createShortcut: (): Promise<boolean> => ipcRenderer.invoke('window:create-shortcut'),
  initialPinned,
  setAlwaysOnTop: (pinned: boolean): Promise<void> => {
    localStorage.setItem(PIN_KEY, String(pinned));
    return ipcRenderer.invoke('window:always-on-top', pinned);
  },
  setCompactMode: (compact: boolean): Promise<void> => ipcRenderer.invoke('window:compact', compact),
  revealDock: (): Promise<void> => ipcRenderer.invoke('window:dock-reveal'),
  onLayout: (callback: (layout: WindowLayout) => void): (() => void) => {
    const listener = (_event: electron.IpcRendererEvent, layout: WindowLayout) => callback(layout);
    ipcRenderer.on('window:layout', listener);
    return () => ipcRenderer.removeListener('window:layout', listener);
  },
  layoutDone: (id: number) => ipcRenderer.send('window:layout-done', id),
  setReducedMotion: (reduce: boolean) => ipcRenderer.send('window:reduced-motion', reduce),
  startDrag: (): Promise<void> => ipcRenderer.invoke('window:drag-start'),
  moveDrag: (): Promise<void> => ipcRenderer.invoke('window:drag-move'),
  endDrag: (): Promise<void> => ipcRenderer.invoke('window:drag-end'),
  close: (): Promise<void> => ipcRenderer.invoke('window:close')
};

contextBridge.exposeInMainWorld('apexMap', api);

export type ApexMapApi = typeof api;
