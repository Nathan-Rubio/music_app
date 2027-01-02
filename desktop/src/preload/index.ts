import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { DesktopApi, IdentifyProgress, LyricsProgress, MeasureProgress, ScanProgress } from '../shared/api';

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
  getAcoustIdKey: () => ipcRenderer.invoke('identify:getKey'),
  setAcoustIdKey: (key) => ipcRenderer.invoke('identify:setKey', key),
  identifySongs: (songIds) => ipcRenderer.invoke('identify:run', songIds),
  onIdentifyProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, progress: IdentifyProgress) => listener(progress);
    ipcRenderer.on('identify:progress', handler);
    return () => ipcRenderer.removeListener('identify:progress', handler);
  },
  cancelIdentify: () => ipcRenderer.invoke('identify:cancel'),
  applySuggestion: (songId) => ipcRenderer.invoke('identify:apply', songId),
  addClaudeAnswers: (answers) => ipcRenderer.invoke('identify:fromClaude', answers),
  measureLoudness: (songIds) => ipcRenderer.invoke('loudness:run', songIds),
  onMeasureProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, progress: MeasureProgress) => listener(progress);
    ipcRenderer.on('loudness:progress', handler);
    return () => ipcRenderer.removeListener('loudness:progress', handler);
  },
  cancelMeasure: () => ipcRenderer.invoke('loudness:cancel'),
  getLyrics: (songId) => ipcRenderer.invoke('lyrics:get', songId),
  findLyrics: (songIds) => ipcRenderer.invoke('lyrics:run', songIds),
  onLyricsProgress: (listener) => {
    const handler = (_event: IpcRendererEvent, progress: LyricsProgress) => listener(progress);
    ipcRenderer.on('lyrics:progress', handler);
    return () => ipcRenderer.removeListener('lyrics:progress', handler);
  },
  cancelLyrics: () => ipcRenderer.invoke('lyrics:cancel'),
};

contextBridge.exposeInMainWorld('api', api);
