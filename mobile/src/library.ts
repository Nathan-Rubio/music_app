import { AssetField, MediaType, Query } from 'expo-media-library';

export type Track = {
  /** Android content:// URI. It doubles as a stable ID and is playable directly. */
  uri: string;
  title: string;
  /** Length in milliseconds (can be null if Android hasn't indexed it). */
  durationMs: number | null;
};

/** Skip ringtones, notification sounds, WhatsApp voice notes and similar short clips. */
const MIN_DURATION_MS = 30_000;

/**
 * Asks Android's media index (MediaStore) for every audio file on the device.
 * Android keeps this index up to date for Music/, Download/ and other folders,
 * so we don't have to walk the file system ourselves.
 */
export async function scanMusic(): Promise<Track[]> {
  const items = await new Query()
    .eq(AssetField.MEDIA_TYPE, MediaType.AUDIO)
    .exeForMetadata();

  return items
    .filter((item) => item.duration == null || item.duration >= MIN_DURATION_MS)
    .map((item) => ({
      uri: item.id,
      title: titleFromFilename(item.filename),
      durationMs: item.duration,
    }))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
}

/** "01 - My Song.mp3" -> "01 - My Song". Real ID3 tags come in a later version. */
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
