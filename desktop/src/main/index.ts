import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import type { MusicFolderState, ScanProgress, SongEdit, SongInfo } from '../shared/api';
import { hasBackup, restoreSong, saveSong } from './editor';
import { readCover, scanLibrary } from './library';
import { loadSettings, saveSettings } from './settings';

/**
 * Covers are shown in the UI through a small private address, cover://song/<song id>,
 * instead of sending every image through the bridge at once. Must be declared before
 * the app is ready.
 */
protocol.registerSchemesAsPrivileged([
  { scheme: 'cover', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

/**
 * Songs found by the last scan: song id → full path. The UI can only ask for covers,
 * show, edit or restore songs in this list, never any other file on the PC.
 */
let knownSongs = new Map<string, string>();
/** The songs as the last scan (and later edits) found them, to compare edits against. */
let songInfo = new Map<string, SongInfo>();
/** The music folder of the last scan. */
let scannedFolder: string | null = null;

/** Originals of edited songs: %APPDATA%\offline-music-desktop\backups, mirroring the music folder. */
function backupFolder(): string {
  return join(app.getPath('userData'), 'backups');
}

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
  // cover://song/<song id>: the embedded cover of a song from the last scan.
  protocol.handle('cover', async (request) => {
    const id = decodeURIComponent(new URL(request.url).pathname.slice(1));
    const path = knownSongs.get(id);
    const cover = path ? await readCover(path) : null;
    if (!cover) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(cover.data), {
      headers: { 'content-type': cover.mimeType, 'cache-control': 'max-age=3600' },
    });
  });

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

  ipcMain.handle('library:showSong', (_event, songId: string) => {
    const path = knownSongs.get(songId);
    if (path) shell.showItemInFolder(path);
  });

  ipcMain.handle('library:scan', async (event) => {
    const { path, missing } = musicFolderState();
    if (!path || missing) return null;

    // Send progress at most ~10 times a second, so a big library doesn't flood the UI.
    let lastSent = 0;
    const report = (progress: ScanProgress) => {
      const now = Date.now();
      if (progress.done === progress.total || now - lastSent > 100) {
        lastSent = now;
        if (!event.sender.isDestroyed()) event.sender.send('library:scanProgress', progress);
      }
    };

    const scan = await scanLibrary(path, report);
    knownSongs = new Map(scan.songs.map((song) => [song.id, join(path, ...song.id.split('/'))]));
    songInfo = new Map(scan.songs.map((song) => [song.id, song]));
    scannedFolder = path;
    return scan;
  });

  ipcMain.handle('songs:save', async (_event, songId: string, edit: SongEdit) => {
    const previous = songInfo.get(songId);
    if (!previous || !scannedFolder) return { ok: false, error: 'This song is no longer in the list. Try Rescan.' };
    const result = await saveSong(scannedFolder, backupFolder(), previous, edit);
    if (result.ok) songInfo.set(songId, result.song);
    return result;
  });

  ipcMain.handle('songs:hasBackup', (_event, songId: string) =>
    songInfo.has(songId) ? hasBackup(backupFolder(), songId) : false,
  );

  ipcMain.handle('songs:restore', async (_event, songId: string) => {
    const previous = songInfo.get(songId);
    if (!previous || !scannedFolder) return { ok: false, error: 'This song is no longer in the list. Try Rescan.' };
    const result = await restoreSong(scannedFolder, backupFolder(), previous);
    if (result.ok) songInfo.set(songId, result.song);
    return result;
  });

  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
