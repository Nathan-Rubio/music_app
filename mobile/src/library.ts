import { AssetField, MediaType, Query } from 'expo-media-library';
import { MusicScanner } from '../modules/music-scanner';
import { migrateTrackIds } from './db';
import { assignKeys } from './songKeys';

export type Track = {
  /**
   * Stable key used in playlists, favorites, hidden songs and resume: built from
   * the file name, so it survives moving the file to another folder and the file
   * being replaced by a retagged copy (for example by Syncthing). See `assignKeys`.
   */
  id: string;
  /** Android's media ID. Changes when a file is moved or replaced. */
  mediaId: string;
  /** File name with extension, when Android reports it. */
  filename: string | null;
  /** content:// URI, playable directly. */
  uri: string;
  title: string;
  artist: string | null;
  album: string | null;
  /** Length in milliseconds (null if Android hasn't indexed it). */
  durationMs: number | null;
  /** Position on its album (null if the file has no track number). */
  trackNo: number | null;
  /** Disc of a multi-disc album (null if unknown). */
  discNo: number | null;
  /** When the file arrived on the phone, in milliseconds since 1970 (null if unknown). */
  addedAt: number | null;
};

/** Skip ringtones, notification sounds, voice notes and similar short clips. */
const MIN_DURATION_MS = 30_000;

/**
 * Lists every song on the device. Uses our native module (which also reads
 * artist/album tags) and falls back to expo-media-library on app builds that
 * don't include it.
 */
export async function scanMusic(): Promise<Track[]> {
  let tracks: Track[];
  try {
    tracks = MusicScanner ? await scanWithNativeModule() : await scanWithMediaLibrary();
  } catch (e) {
    console.warn('Native music scan failed, using basic scan', e);
    tracks = await scanWithMediaLibrary();
  }
  const songs = assignKeys(tracks.filter((t) => t.durationMs == null || t.durationMs >= MIN_DURATION_MS));
  try {
    await migrateTrackIds(new Map(songs.map((t) => [t.mediaId, t.id])));
  } catch (e) {
    console.warn('Failed to update saved song IDs', e);
  }
  return songs.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
}

async function scanWithNativeModule(): Promise<Track[]> {
  const rows = await MusicScanner!.getTracksAsync();
  return rows.map((row) => ({
    id: '',
    mediaId: idFromUri(row.uri),
    filename: row.filename,
    uri: row.uri,
    title: row.title?.trim() || titleFromFilename(row.filename),
    artist: row.artist?.trim() || null,
    album: row.album?.trim() || null,
    durationMs: row.durationMs,
    ...splitTrackNumber(row.trackNumber),
    addedAt: row.dateAdded != null ? row.dateAdded * 1000 : null,
  }));
}

/** Android stores disc 2, track 5 as 2005; a plain 5 means track 5 with no disc. */
function splitTrackNumber(value: number | null): { trackNo: number | null; discNo: number | null } {
  if (value == null || value <= 0) return { trackNo: null, discNo: null };
  const trackNo = value % 1000 || null;
  const disc = Math.floor(value / 1000);
  return { trackNo, discNo: disc > 0 ? disc : null };
}

async function scanWithMediaLibrary(): Promise<Track[]> {
  const items = await new Query().eq(AssetField.MEDIA_TYPE, MediaType.AUDIO).exeForMetadata();
  return items.map((item) => ({
    id: '',
    mediaId: idFromUri(item.id),
    filename: item.filename,
    uri: item.id,
    title: titleFromFilename(item.filename),
    artist: null,
    album: null,
    durationMs: item.duration,
    trackNo: null,
    discNo: null,
    addedAt: item.creationTime ?? item.modificationTime ?? null,
  }));
}

/** content://media/external/audio/media/123 -> "123" */
function idFromUri(uri: string): string {
  return uri.substring(uri.lastIndexOf('/') + 1);
}

function titleFromFilename(filename: string | null): string {
  if (!filename) return 'Unknown track';
  return filename.replace(/\.[^./]+$/, '');
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** "Artist · Album", or whichever of the two exists. */
export function subtitleFor(track: Track): string {
  return [track.artist, track.album].filter(Boolean).join(' · ') || 'Unknown artist';
}

/** Fisher–Yates shuffle; returns a new array. */
export function shuffled<T>(items: T[]): T[] {
  const result = items.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
