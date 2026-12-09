import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import type { MusicFolderState } from '../shared/api';
import { summarizeFolder } from './library';
import { loadSettings, saveSettings } from './settings';

/**
 * Main process: the Node.js side of the app. It creates the window and, in
 * later steps, reads your music folder, edits tags and talks to the phone.
 */
function createWindow(): void {
  const window = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 760,
    minHeight: 500,
    title: 'Offline Music',
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // Security: the UI can't use Node.js directly. It only gets the functions
      // the preload script exposes.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.once('ready-to-show', () => window.show());

  // Open web links in the normal browser, not inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // In development, load the live-reloading dev server; otherwise the built files.
  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

function isFolder(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The remembered folder, checking it still exists. */
function musicFolderState(): MusicFolderState {
  const path = loadSettings().musicFolder ?? null;
  if (!path) return { path: null, missing: false };
  return { path, missing: !isFolder(path) };
}

app.whenReady().then(() => {
  // Answers to requests from the UI (see src/preload/index.ts).
  ipcMain.handle('app:getVersion', () => app.getVersion());

  ipcMain.handle('library:getFolder', () => musicFolderState());

  ipcMain.handle('library:chooseFolder', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const current = musicFolderState();
    const options: Electron.OpenDialogOptions = {
      title: 'Choose your music folder',
      buttonLabel: 'Use this folder',
      properties: ['openDirectory'],
      defaultPath: current.path && !current.missing ? current.path : app.getPath('music'),
    };
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return current;
    saveSettings({ musicFolder: result.filePaths[0] });
    return musicFolderState();
  });

  ipcMain.handle('library:openFolder', async () => {
    const { path, missing } = musicFolderState();
    if (path && !missing) await shell.openPath(path);
  });

  ipcMain.handle('library:summarize', async () => {
    const { path, missing } = musicFolderState();
    if (!path || missing) return null;
    return summarizeFolder(path);
  });

  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
