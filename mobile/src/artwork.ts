import { MusicScanner } from '../modules/music-scanner';

/**
 * Cover art for a song, as a file:// URI (or null if the song has none).
 * The native side saves each cover to the app's cache once; this in-memory map
 * avoids asking it again while the app is open.
 */
const cache = new Map<string, Promise<string | null>>();

/** Call when songs changed, so new covers are picked up. */
export function forgetArtwork() {
  cache.clear();
}

export function getArtwork(uri: string, sizePx: number): Promise<string | null> {
  if (!MusicScanner) return Promise.resolve(null);
  const key = `${uri}|${sizePx}`;
  let result = cache.get(key);
  if (!result) {
    result = MusicScanner.getArtworkAsync(uri, Math.round(sizePx)).catch(() => null);
    cache.set(key, result);
  }
  return result;
}
