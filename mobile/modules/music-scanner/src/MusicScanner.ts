import { requireOptionalNativeModule, type NativeModule } from 'expo';

export type ScannedTrack = {
  /** content:// URI: stable ID and directly playable. */
  uri: string;
  filename: string | null;
  /** From the file's tags. Android falls back to the file name when there is no title tag. */
  title: string | null;
  artist: string | null;
  album: string | null;
  albumId: string | null;
  trackNumber: number | null;
  durationMs: number | null;
  /** Seconds since 1970. */
  dateAdded: number | null;
};

type MusicScannerEvents = {
  /** Audio files were added, changed or removed (sent once things have been quiet for a moment). */
  onLibraryChanged: () => void;
};

type MusicScannerModule = InstanceType<typeof NativeModule<MusicScannerEvents>> & {
  getTracksAsync(): Promise<ScannedTrack[]>;
  getArtworkAsync(uri: string, size: number): Promise<string | null>;
};

/**
 * The native module, or null when running on an app build that doesn't include it
 * (for example, an older APK receiving an over-the-air update). Callers should fall
 * back to the basic scanner in that case.
 */
export const MusicScanner = requireOptionalNativeModule<MusicScannerModule>('MusicScanner');
