import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopApi } from '../shared/api';

/**
 * Preload: runs before the UI loads and exposes a small, explicit set of
 * functions as `window.api`. Each one sends a message to the main process.
 */
const api: DesktopApi = {
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
};

contextBridge.exposeInMainWorld('api', api);
