/**
 * The functions the UI can call in the main process. Shared by the preload
 * script (which implements it) and the UI (which uses it), so both sides agree.
 */
export type DesktopApi = {
  /** App version from package.json. */
  getVersion: () => Promise<string>;

  /** The remembered music folder, or null if none is chosen or it no longer exists. */
  getMusicFolder: () => Promise<MusicFolderState>;
  /** Opens the Windows folder picker. Returns the new state (unchanged if cancelled). */
  chooseMusicFolder: () => Promise<MusicFolderState>;
  /** Opens the music folder in File Explorer. */
  openMusicFolder: () => Promise<void>;
  /** Counts the audio files in the music folder, including all folders inside it. */
  summarizeMusicFolder: () => Promise<FolderSummary | null>;
};

export type MusicFolderState = {
  path: string | null;
  /** True if a folder was remembered but can't be found anymore (moved, renamed, drive unplugged). */
  missing: boolean;
};

export type FolderSummary = {
  songs: number;
  /** How many folders inside the main folder contain songs. */
  subfolders: number;
  /** Whether the main folder itself contains songs (not only its subfolders). */
  inMainFolder: boolean;
  /** Count per file type, e.g. { mp3: 120, m4a: 3 }. */
  byType: Record<string, number>;
};
