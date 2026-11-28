import { AssetField, MediaType, Query } from 'expo-media-library';
import { MusicScanner } from '../modules/music-scanner';

export type Track = {
  /** Android's media ID for the file. Stable across rescans; used in playlists. */
  id: string;
  /** content:// URI, playable directly. */
  uri: string;
  title: string;
  artist: string | null;
  album: string | null;
  /** Length in milliseconds (null if Android hasn't indexed it). */
  durationMs: number | null;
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
  return tracks
    .filter((t) => t.durationMs == null || t.durationMs >= MIN_DURATION_MS)
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
}

async function scanWithNativeModule(): Promise<Track[]> {
  const rows = await MusicScanner!.getTracksAsync();
  return rows.map((row) => ({
    id: idFromUri(row.uri),
    uri: row.uri,
    title: row.title?.trim() || titleFromFilename(row.filename),
    artist: row.artist?.trim() || null,
    album: row.album?.trim() || null,
    durationMs: row.durationMs,
  }));
}

async function scanWithMediaLibrary(): Promise<Track[]> {
  const items = await new Query().eq(AssetField.MEDIA_TYPE, MediaType.AUDIO).exeForMetadata();
  return items.map((item) => ({
    id: idFromUri(item.id),
    uri: item.id,
    title: titleFromFilename(item.filename),
    artist: null,
    album: null,
    durationMs: item.duration,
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
