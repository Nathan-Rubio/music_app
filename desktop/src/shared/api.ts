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
  /** Shows one song in File Explorer, selected. */
  showSongInFolder: (songId: string) => Promise<void>;

  /**
   * Reads every song in the music folder (including all folders inside it):
   * tags, cover, length, and what looks wrong. Returns null if no folder is chosen.
   */
  scanLibrary: () => Promise<LibraryScan | null>;
  /** Called while a scan runs. Returns a function that stops listening. */
  onScanProgress: (listener: (progress: ScanProgress) => void) => () => void;

  /**
   * Writes the edited info into the song's file. The first time a song is changed, the
   * original file is copied to the backup folder, so it can be restored.
   */
  saveSong: (songId: string, edit: SongEdit) => Promise<SaveResult>;
  /** Whether an original copy of this song is in the backup folder. */
  hasBackup: (songId: string) => Promise<boolean>;
  /** Puts the original file back from the backup folder. */
  restoreSong: (songId: string) => Promise<SaveResult>;
};

/** Everything the song editor can change. Empty text and null numbers remove the tag. */
export type SongEdit = {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  genre: string;
  trackNumber: number | null;
  trackTotal: number | null;
  discNumber: number | null;
  discTotal: number | null;
  year: number | null;
  compilation: boolean;
  cover: CoverEdit;
};

/** Keep the cover, remove it, or replace it with a JPEG image (the editor converts other images). */
export type CoverEdit = { kind: 'keep' } | { kind: 'remove' } | { kind: 'set'; jpeg: Uint8Array };

export type SaveResult =
  | { ok: true; song: SongInfo; changed: boolean }
  | { ok: false; error: string };

export type MusicFolderState = {
  path: string | null;
  /** True if a folder was remembered but can't be found anymore (moved, renamed, drive unplugged). */
  missing: boolean;
};

export type ScanProgress = {
  /** What the scan is doing: finding files, reading their tags, or comparing possible duplicates. */
  stage: 'finding' | 'reading' | 'duplicates';
  done: number;
  total: number;
};

export type LibraryScan = {
  folder: string;
  songs: SongInfo[];
  summary: FolderSummary;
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

export type SongInfo = {
  /** Path inside the music folder, with "/" separators, e.g. "new music/Lycoris.mp3". Unique per song. */
  id: string;
  /** File name, e.g. "Lycoris.mp3". */
  fileName: string;
  /** Folder inside the music folder, "" for the main folder. */
  folder: string;
  /** File type in lower case, e.g. "mp3". */
  type: string;
  sizeBytes: number;
  /** Last change time of the file, used so a changed cover is shown fresh. */
  modifiedMs: number;
  /** Length in seconds, or null if it couldn't be read. */
  durationSec: number | null;

  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  trackNumber: number | null;
  trackTotal: number | null;
  discNumber: number | null;
  discTotal: number | null;
  year: number | null;
  genre: string | null;
  /** Marked as part of a compilation ("Various Artists"). */
  compilation: boolean;
  hasCover: boolean;

  problems: SongProblem[];
  /** Other songs with exactly the same audio (only set when "duplicate" is a problem). */
  duplicateIds: string[];
};

/**
 * What can be wrong with a song:
 * - no-title / no-artist / no-album: the tag is missing, so the phone shows the file name or "Unknown".
 * - title-looks-wrong: the title still has video junk, like "(Official Video)" or a YouTube id,
 *   or it is the whole "Artist - Title" file name.
 * - no-cover: no embedded cover image.
 * - duplicate: another file has exactly the same audio.
 * - unreadable: the file couldn't be read at all (damaged, or not really an audio file).
 */
export type SongProblem =
  | 'no-title'
  | 'no-artist'
  | 'no-album'
  | 'title-looks-wrong'
  | 'no-cover'
  | 'duplicate'
  | 'unreadable';
