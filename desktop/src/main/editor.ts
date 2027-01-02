import { copyFile, mkdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseFile, updateFile, type TagPatch } from 'music-metadata';
import type { SaveResult, SongEdit, SongInfo } from '../shared/api';
import { readSong } from './library';
import type { Loudness } from './loudness';

/**
 * Writing tags into song files, with a backup of each original.
 *
 * Tags are written by music-metadata as ID3v2.4 for MP3 (the format the phone and
 * Windows read best), through a temporary file that replaces the original only when
 * it's complete, so a crash or full disk can't leave a half-written song.
 */

/** Where the original of a song is kept: the backup folder mirrors the music folder. */
export function backupPathFor(backupRoot: string, songId: string): string {
  return join(backupRoot, ...songId.split('/'));
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** Copies the original file to the backup folder, only the first time, so the true original is kept. */
async function backUpOnce(path: string, backup: string): Promise<void> {
  if (await exists(backup)) return;
  await mkdir(dirname(backup), { recursive: true });
  await copyFile(path, backup);
}

function text(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * Builds the change to write: only fields that differ from what's in the file now, so
 * untouched tags (dates, MusicBrainz ids, lyrics…) stay exactly as they are.
 */
async function buildPatch(path: string, edit: SongEdit): Promise<TagPatch> {
  const { common } = await parseFile(path);
  const patch: TagPatch = {};

  const texts = [
    ['title', edit.title, common.title],
    ['artist', edit.artist, common.artist],
    ['album', edit.album, common.album],
    ['albumArtist', edit.albumArtist, common.albumArtist],
  ] as const;
  for (const [key, next, current] of texts) {
    const value = text(next);
    if (value !== (current?.trim() || null)) patch[key] = value;
  }

  const genre = text(edit.genre);
  if (genre !== (common.genres?.[0]?.trim() || null)) patch.genres = genre;

  if (edit.trackNumber !== (common.trackNumber ?? null) || edit.trackTotal !== (common.trackTotal ?? null)) {
    patch.track = edit.trackNumber === null && edit.trackTotal === null ? null : { no: edit.trackNumber, of: edit.trackTotal };
  }
  if (edit.discNumber !== (common.discNumber ?? null) || edit.discTotal !== (common.discTotal ?? null)) {
    patch.disk = edit.discNumber === null && edit.discTotal === null ? null : { no: edit.discNumber, of: edit.discTotal };
  }
  if (edit.year !== (common.year ?? null)) {
    // A full release date ("2013-12-...") would disagree with a new year, so the year replaces it.
    patch.date = edit.year === null ? null : String(edit.year);
  }
  if (edit.compilation !== (common.compilation === true)) {
    // Removing the flag instead of writing "0" is what Android and other players expect.
    patch.compilation = edit.compilation ? true : null;
  }

  const mb = edit.musicbrainz;
  if (mb) {
    const same = (a: readonly string[] | undefined, b: readonly string[]) => (a ?? []).join() === b.join();
    const ids = [
      ['mbRecordingId', mb.recordingId, common.mbRecordingId],
      ['mbReleaseId', mb.releaseId, common.mbReleaseId],
      ['mbReleaseGroupId', mb.releaseGroupId, common.mbReleaseGroupId],
      ['mbReleaseTrackId', mb.releaseTrackId ?? '', common.mbReleaseTrackId],
    ] as const;
    for (const [key, next, current] of ids) if ((next || null) !== (current ?? null)) patch[key] = next || null;
    if (!same(common.mbArtistId, mb.artistIds)) patch.mbArtistId = mb.artistIds.length ? mb.artistIds : null;
    if (!same(common.mbAlbumArtistId, mb.albumArtistIds)) {
      patch.mbAlbumArtistId = mb.albumArtistIds.length ? mb.albumArtistIds : null;
    }
    // Details of the old release (e.g. a compilation Picard picked) would no longer be true.
    if (common.mbReleaseId && mb.releaseId !== common.mbReleaseId) {
      if (common.barcode) patch.barcode = null;
      if (common.catalogNumber?.length) patch.catalogNumber = null;
      if (common.labels?.length) patch.labels = null;
      if (common.asin) patch.asin = null;
      if (common.releaseCountry) patch.releaseCountry = null;
      if (common.releaseType?.length) patch.releaseType = null;
      if (common.releaseStatus) patch.releaseStatus = null;
      if (common.originalDate) patch.originalDate = null;
    }
  }

  if (edit.lyrics !== undefined) patch.lyrics = text(edit.lyrics.replace(/\r\n?/g, '\n'));

  if (edit.cover.kind === 'remove' && (common.picture?.length ?? 0) > 0) {
    patch.picture = null;
  } else if (edit.cover.kind === 'set') {
    patch.picture = [{ format: 'image/jpeg', type: 'Cover (front)', description: '', data: edit.cover.jpeg }];
  }
  return patch;
}

/**
 * Writes an edit into a song. `previous` is the song as the list shows it; what the scan
 * found about the audio (duplicates) is kept, since editing tags doesn't change the audio.
 */
export async function saveSong(
  root: string,
  backupRoot: string,
  previous: SongInfo,
  edit: SongEdit,
): Promise<SaveResult> {
  const path = join(root, ...previous.id.split('/'));
  try {
    const patch = await buildPatch(path, edit);
    const changed = Object.keys(patch).length > 0;
    if (changed) {
      await backUpOnce(path, backupPathFor(backupRoot, previous.id));
      await updateFile(path, patch);
    }
    return { ok: true, changed, song: await reread(root, path, previous) };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}

/**
 * Writes how loud a song is as the standard ReplayGain tags, which the phone app's
 * "Even volume" (and many other players) read. All other tags stay as they are.
 */
export async function saveLoudness(
  root: string,
  backupRoot: string,
  previous: SongInfo,
  loudness: Loudness,
): Promise<SaveResult> {
  const path = join(root, ...previous.id.split('/'));
  try {
    await backUpOnce(path, backupPathFor(backupRoot, previous.id));
    await updateFile(path, {
      replayGainTrackGain: `${loudness.gainDb.toFixed(2)} dB`,
      replayGainTrackPeak: loudness.peak.toFixed(6),
    });
    return { ok: true, changed: true, song: await reread(root, path, previous) };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}

/** Writes lyrics (plain or LRC text) into a song, in the standard lyrics tag that the phone app reads. */
export async function saveLyrics(
  root: string,
  backupRoot: string,
  previous: SongInfo,
  lyrics: string,
): Promise<SaveResult> {
  const path = join(root, ...previous.id.split('/'));
  try {
    await backUpOnce(path, backupPathFor(backupRoot, previous.id));
    await updateFile(path, { lyrics });
    return { ok: true, changed: true, song: await reread(root, path, previous) };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}

/** Puts the original back from the backup folder. The backup stays, in case it's needed again. */
export async function restoreSong(root: string, backupRoot: string, previous: SongInfo): Promise<SaveResult> {
  const path = join(root, ...previous.id.split('/'));
  const backup = backupPathFor(backupRoot, previous.id);
  try {
    if (!(await exists(backup))) return { ok: false, error: 'There is no backup of this song.' };
    await copyFile(backup, path);
    return { ok: true, changed: true, song: await reread(root, path, previous) };
  } catch (error) {
    return { ok: false, error: describeError(error) };
  }
}

export function hasBackup(backupRoot: string, songId: string): Promise<boolean> {
  return exists(backupPathFor(backupRoot, songId));
}

async function reread(root: string, path: string, previous: SongInfo): Promise<SongInfo> {
  const song = await readSong(root, { path, folder: dirname(path) });
  if (previous.problems.includes('duplicate')) {
    song.problems.push('duplicate');
    song.duplicateIds = previous.duplicateIds;
  }
  return song;
}

function describeError(error: unknown): string {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
    return 'The file is in use or read-only. Close any player or program that has it open, then try again.';
  }
  if (code === 'ENOSPC') return 'The disk is full.';
  if (code === 'ENOENT') return 'The file is gone. It may have been moved or deleted; try Rescan.';
  return error instanceof Error ? error.message : String(error);
}
