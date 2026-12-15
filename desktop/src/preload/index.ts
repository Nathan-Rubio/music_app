import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { DesktopApi, ScanProgress } from '../shared/api';

/**
 * Preload: runs before the UI loads and exposes a small, explicit set of
 * functions as `window.api`. Each one sends a message to the main process.
 */
const api: DesktopApi = {
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  getMusicFolder: () => ipcRenderer.invoke('library:getFolder'),
  chooseMusicFolder: () => ipcRenderer.invoke('library:chooseFolder'),
  openMusicFolder: () => ipcRenderer.invoke('library:openFolder'),
  showSongInFolder: (songId) => ipcRenderer.invoke('library:showSong', songId),
  scanLibrary: () => ipcRenderer.invoke('library:scan'),
  onScanProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, progress: ScanProgress) => listener(progress);
    ipcRenderer.on('library:scanProgress', handler);
    return () => ipcRenderer.removeListener('library:scanProgress', handler);
  },
  saveSong: (songId, edit) => ipcRenderer.invoke('songs:save', songId, edit),
  hasBackup: (songId) => ipcRenderer.invoke('songs:hasBackup', songId),
  restoreSong: (songId) => ipcRenderer.invoke('songs:restore', songId),
};

contextBridge.exposeInMainWorld('api', api);
