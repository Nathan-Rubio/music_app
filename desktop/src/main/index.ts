import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, shell } from 'electron';
import type {
  Identification,
  IdentifyProgress,
  IdentifyRun,
  MusicFolderState,
  ScanProgress,
  SongEdit,
  SongInfo,
  Suggestion,
} from '../shared/api';
import { hasBackup, restoreSong, saveSong } from './editor';
import { BadKeyError, findFpcalc, identifyFile } from './identify';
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

/** Suggestions from the last identify run, with their covers, until they're applied. */
const suggestions = new Map<string, { suggestion: Suggestion; cover: Uint8Array | null }>();
/** Set to stop the identify run that is going on. */
let identifyCancelled = false;
let identifying = false;

/** Any image as a JPEG of at most 800 px, the same as covers chosen in the editor. */
function toCoverJpeg(data: Uint8Array): Uint8Array | null {
  let image = nativeImage.createFromBuffer(Buffer.from(data));
  if (image.isEmpty()) return null;
  const { width, height } = image.getSize();
  if (Math.max(width, height) > 800) {
    image = image.resize(width >= height ? { width: 800, quality: 'best' } : { height: 800, quality: 'best' });
  }
  return new Uint8Array(image.toJPEG(90));
}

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
  // cover://suggestion/<song id>: the cover found for it by Identify.
  protocol.handle('cover', async (request) => {
    const url = new URL(request.url);
    const id = decodeURIComponent(url.pathname.slice(1));
    if (url.hostname === 'suggestion') {
      const found = suggestions.get(id)?.cover;
      if (!found) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(found), { headers: { 'content-type': 'image/jpeg' } });
    }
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

  ipcMain.handle('identify:getKey', () => loadSettings().acoustIdKey ?? '');
  ipcMain.handle('identify:setKey', (_event, key: string) => {
    saveSettings({ acoustIdKey: String(key).trim() });
  });
  ipcMain.handle('identify:cancel', () => {
    identifyCancelled = true;
  });

  ipcMain.handle('identify:run', async (event, songIds: string[]): Promise<IdentifyRun> => {
    const key = loadSettings().acoustIdKey;
    if (!key) return { ok: false, problem: 'no-key', message: 'Add your AcoustID key first.' };
    const fpcalc = findFpcalc(app.getAppPath());
    if (!fpcalc) {
      return {
        ok: false,
        problem: 'no-fpcalc',
        message: 'fpcalc.exe, the tool that reads the sound of a song, is missing. See the README.',
      };
    }
    if (!scannedFolder || identifying) {
      return { ok: false, problem: 'no-scan', message: 'Wait for the scan (or the identify run) to finish.' };
    }

    identifying = true;
    identifyCancelled = false;
    const ids = songIds.filter((id) => knownSongs.has(id));
    const results: Identification[] = [];
    const send = (progress: IdentifyProgress) => {
      if (!event.sender.isDestroyed()) event.sender.send('identify:progress', progress);
    };
    try {
      send({ done: 0, total: ids.length, result: null });
      for (const songId of ids) {
        if (identifyCancelled) break;
        let result: Identification;
        try {
          const found = await identifyFile(fpcalc, key, knownSongs.get(songId)!);
          if (found) {
            const cover = found.cover ? toCoverJpeg(found.cover) : null;
            const suggestion = { ...found.suggestion, hasCover: cover !== null };
            suggestions.set(songId, { suggestion, cover });
            result = { songId, status: 'found', suggestion, message: null };
          } else {
            result = { songId, status: 'not-found', suggestion: null, message: "AcoustID doesn't know this recording." };
          }
        } catch (error) {
          if (error instanceof BadKeyError) {
            return { ok: false, problem: 'bad-key', message: 'AcoustID refused the key. Check that it was copied whole.' };
          }
          result = { songId, status: 'error', suggestion: null, message: (error as Error).message };
        }
        results.push(result);
        send({ done: results.length, total: ids.length, result });
      }
      return { ok: true, results, cancelled: identifyCancelled };
    } finally {
      identifying = false;
    }
  });

  ipcMain.handle('identify:apply', async (_event, songId: string) => {
    const previous = songInfo.get(songId);
    const found = suggestions.get(songId);
    if (!previous || !scannedFolder) return { ok: false, error: 'This song is no longer in the list. Try Rescan.' };
    if (!found) return { ok: false, error: 'Identify this song again; the suggestion is gone.' };
    const { suggestion: s, cover } = found;
    const edit: SongEdit = {
      title: s.title,
      artist: s.artist,
      album: s.album || (previous.album ?? ''),
      albumArtist: s.album ? s.albumArtist : (previous.albumArtist ?? ''),
      // Genres aren't on MusicBrainz releases: keep the song's own.
      genre: previous.genre ?? '',
      trackNumber: s.album ? s.trackNumber : previous.trackNumber,
      trackTotal: s.album ? s.trackTotal : previous.trackTotal,
      discNumber: s.album ? s.discNumber : previous.discNumber,
      discTotal: s.album ? null : previous.discTotal,
      year: s.year ?? previous.year,
      compilation: s.compilation,
      cover: cover ? { kind: 'set', jpeg: cover } : { kind: 'keep' },
      musicbrainz: s.musicbrainz,
    };
    const result = await saveSong(scannedFolder, backupFolder(), previous, edit);
    if (result.ok) {
      songInfo.set(songId, result.song);
      suggestions.delete(songId);
    }
    return result;
  });

  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
