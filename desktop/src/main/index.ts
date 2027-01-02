import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, nativeImage, protocol, shell } from 'electron';
import type {
  ClaudeAnswer,
  Identification,
  IdentifyProgress,
  IdentifyRun,
  LyricsProgress,
  LyricsRun,
  MeasureProgress,
  MeasureRun,
  MusicFolderState,
  ScanProgress,
  SongEdit,
  SongInfo,
  Suggestion,
} from '../shared/api';
import { serveAudio } from './audio';
import { hasBackup, restoreSong, saveLoudness, saveLyrics, saveSong } from './editor';
import { BadKeyError, fetchCover, findFpcalc, identifyFile, releaseGroupOf } from './identify';
import { readCover, readLyrics, scanLibrary } from './library';
import { measureAll } from './loudnessPool';
import { findLyrics } from './lyrics';
import { loadSettings, saveSettings } from './settings';

/**
 * Covers are shown in the UI through a small private address, cover://song/<song id>,
 * instead of sending every image through the bridge at once. The player gets its sound
 * the same way, from song://play/<song id>. Must be declared before the app is ready.
 */
protocol.registerSchemesAsPrivileged([
  { scheme: 'cover', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: 'song', privileges: { standard: true, secure: true, stream: true } },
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
let measureCancelled = false;
let measuring = false;
let lyricsCancelled = false;
let findingLyrics = false;
/** How many songs are looked up at the same time. Few, to be polite to a free service. */
const LYRICS_LOOKUPS = 3;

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

  protocol.handle('song', async (request) => {
    const url = new URL(request.url);
    const path = knownSongs.get(decodeURIComponent(url.pathname.slice(1)));
    if (!path) return new Response(null, { status: 404 });
    return serveAudio(path, url.href, request.headers.get('range'));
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

  ipcMain.handle('identify:fromClaude', async (_event, answers: ClaudeAnswer[]): Promise<Identification[]> => {
    const results: Identification[] = [];
    for (const answer of Array.isArray(answers) ? answers : []) {
      const previous = songInfo.get(answer?.songId);
      if (!previous) continue;
      // The reply was read in the UI; check again here, since this is what gets written.
      const str = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 300) : '');
      const num = (value: unknown, max: number) =>
        typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= max ? value : null;
      const title = str(answer.title);
      const artist = str(answer.artist);
      if (!title || !artist) continue;
      const album = str(answer.album);
      const releaseId = /^[0-9a-f-]{36}$/i.test(str(answer.releaseId)) ? str(answer.releaseId) : '';

      // A cover only from the Cover Art Archive, for the release Claude named; you see it before applying.
      // If that edition has no cover, another edition of the same album may.
      const releaseGroupId = releaseId ? ((await releaseGroupOf(releaseId)) ?? '') : '';
      const found = releaseId ? await fetchCover({ releaseId, releaseGroupId }).catch(() => null) : null;
      const cover = found ? toCoverJpeg(found) : null;
      const sure = answer.sure === true;
      const notes = [
        sure ? str(answer.note) : null,
        releaseId && !cover ? 'No cover found for the release Claude named; add one in the editor.' : null,
      ].filter(Boolean);
      const albumArtist = album ? str(answer.albumArtist) || artist : '';
      const suggestion: Suggestion = {
        title,
        artist,
        album,
        albumArtist,
        trackNumber: album ? num(answer.trackNumber, 999) : null,
        trackTotal: album ? num(answer.trackTotal, 999) : null,
        discNumber: album ? num(answer.discNumber, 99) : null,
        year: num(answer.year, 2999),
        compilation: /^various artists$/i.test(albumArtist),
        releaseType: '',
        hasCover: cover !== null,
        source: 'claude',
        score: null,
        sure,
        doubt: sure ? null : str(answer.note) || 'Claude is not sure',
        musicbrainz: null,
      };
      suggestions.set(previous.id, { suggestion, cover });
      // Notes worth showing next to the suggestion, e.g. "the 2019 remaster" or a missing cover.
      results.push({ songId: previous.id, status: 'found', suggestion, message: notes.join(' ') || null });
    }
    return results;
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
      musicbrainz: s.musicbrainz ?? undefined,
    };
    const result = await saveSong(scannedFolder, backupFolder(), previous, edit);
    if (result.ok) {
      songInfo.set(songId, result.song);
      suggestions.delete(songId);
    }
    return result;
  });

  ipcMain.handle('loudness:cancel', () => {
    measureCancelled = true;
  });

  ipcMain.handle('loudness:run', async (event, songIds: string[]): Promise<MeasureRun> => {
    const root = scannedFolder;
    if (!root || measuring) return { ok: false, error: 'Wait for the scan (or the measuring) to finish.' };
    measuring = true;
    measureCancelled = false;
    const songs = songIds.flatMap((id) => (knownSongs.has(id) ? [{ id, path: knownSongs.get(id)! }] : []));
    const failed: { songId: string; error: string }[] = [];
    let done = 0;
    const send = (song: SongInfo | null) => {
      const progress: MeasureProgress = { done, total: songs.length, song };
      if (!event.sender.isDestroyed()) event.sender.send('loudness:progress', progress);
    };
    try {
      send(null);
      await measureAll(
        songs,
        () => measureCancelled || event.sender.isDestroyed(),
        async (songId, { loudness, error }) => {
          let saved: SongInfo | null = null;
          if (loudness) {
            const result = await saveLoudness(root, backupFolder(), songInfo.get(songId)!, loudness);
            if (result.ok) songInfo.set(songId, (saved = result.song));
            else error = result.error;
          } else {
            error ??= 'This file is silent.';
          }
          if (error) failed.push({ songId, error });
          done++;
          send(saved);
        },
      );
      return { ok: true, measured: done - failed.length, failed, cancelled: done < songs.length };
    } catch (error) {
      return { ok: false, error: (error as Error).message };
    } finally {
      measuring = false;
    }
  });

  ipcMain.handle('lyrics:get', async (_event, songId: string) => {
    const path = knownSongs.get(songId);
    return path ? readLyrics(path).catch(() => '') : '';
  });

  ipcMain.handle('lyrics:cancel', () => {
    lyricsCancelled = true;
  });

  ipcMain.handle('lyrics:run', async (event, songIds: string[]): Promise<LyricsRun> => {
    const root = scannedFolder;
    if (!root || findingLyrics) return { ok: false, error: 'Wait for the scan (or the lyrics search) to finish.' };
    findingLyrics = true;
    lyricsCancelled = false;
    const ids = songIds.filter((id) => songInfo.has(id));
    const run = { synced: 0, plain: 0, instrumental: 0, notFound: [] as string[], failed: [] as { songId: string; error: string }[] };
    let next = 0;
    let done = 0;
    const send = (song: SongInfo | null) => {
      const progress: LyricsProgress = { done, total: ids.length, song };
      if (!event.sender.isDestroyed()) event.sender.send('lyrics:progress', progress);
    };
    const lookUp = async (songId: string): Promise<SongInfo | null> => {
      const { title, artist, durationSec } = songInfo.get(songId)!;
      if (!title || !artist) {
        run.failed.push({ songId, error: 'Needs a title and an artist first.' });
        return null;
      }
      const found = await findLyrics({ title, artist, durationSec });
      if (!found) run.notFound.push(songId);
      else if (found.kind === 'instrumental') run.instrumental++;
      else {
        const result = await saveLyrics(root, backupFolder(), songInfo.get(songId)!, found.text);
        if (!result.ok) throw new Error(result.error);
        songInfo.set(songId, result.song);
        run[found.kind]++;
        return result.song;
      }
      return null;
    };
    const worker = async () => {
      while (next < ids.length && !lyricsCancelled && !event.sender.isDestroyed()) {
        const songId = ids[next++];
        let saved: SongInfo | null = null;
        try {
          saved = await lookUp(songId);
        } catch (error) {
          run.failed.push({ songId, error: (error as Error).message });
        }
        done++;
        send(saved);
      }
    };
    try {
      send(null);
      await Promise.all(Array.from({ length: LYRICS_LOOKUPS }, worker));
      return { ok: true, ...run, cancelled: done < ids.length };
    } finally {
      findingLyrics = false;
    }
  });

  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
