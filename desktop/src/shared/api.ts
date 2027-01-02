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

  /** The AcoustID application key, or "" if none is set. */
  getAcoustIdKey: () => Promise<string>;
  setAcoustIdKey: (key: string) => Promise<void>;
  /**
   * Identifies songs by their sound (AcoustID) and looks up their album on MusicBrainz.
   * Nothing is written; each result is a suggestion to approve with applySuggestion.
   */
  identifySongs: (songIds: string[]) => Promise<IdentifyRun>;
  /** Called after each song while identifying. Returns a function that stops listening. */
  onIdentifyProgress: (listener: (progress: IdentifyProgress) => void) => () => void;
  /** Stops identifying after the current song. */
  cancelIdentify: () => Promise<void>;
  /** Writes a suggestion from the last identify run into the song (with a backup, like saveSong). */
  applySuggestion: (songId: string) => Promise<SaveResult>;
  /**
   * Turns the answers read from Claude's reply into suggestions (fetching covers for the
   * MusicBrainz releases it names), ready to approve and apply like the others.
   */
  addClaudeAnswers: (answers: ClaudeAnswer[]) => Promise<Identification[]>;

  /**
   * Measures how loud each song is and writes it into the file as ReplayGain tags (with a
   * backup, like saveSong), for the phone's "Even volume". MP3 only. The sound isn't changed.
   */
  measureLoudness: (songIds: string[]) => Promise<MeasureRun>;
  /** Called after each song while measuring. Returns a function that stops listening. */
  onMeasureProgress: (listener: (progress: MeasureProgress) => void) => () => void;
  /** Stops after the songs being measured right now. */
  cancelMeasure: () => Promise<void>;

  /** The lyrics inside a song: LRC text ("[00:12.34]line") if they're timed, "" if it has none. */
  getLyrics: (songId: string) => Promise<string>;
  /** Looks up lyrics online and writes them into the files (with a backup, like saveSong). MP3 only. */
  findLyrics: (songIds: string[]) => Promise<LyricsRun>;
  onLyricsProgress: (listener: (progress: LyricsProgress) => void) => () => void;
  cancelLyrics: () => Promise<void>;
};

/** `song` is the one just saved; null at the start and when it failed. */
export type MeasureProgress = { done: number; total: number; song: SongInfo | null };

export type MeasureRun =
  | { ok: true; measured: number; failed: { songId: string; error: string }[]; cancelled: boolean }
  | { ok: false; error: string };

/** `song` is the one just saved; null at the start and when nothing was saved. */
export type LyricsProgress = { done: number; total: number; song: SongInfo | null };

export type LyricsRun =
  | {
      ok: true;
      synced: number;
      plain: number;
      instrumental: number;
      /** Ids of the songs the service has no lyrics for. */
      notFound: string[];
      failed: { songId: string; error: string }[];
      cancelled: boolean;
    }
  | { ok: false; error: string };

/** One song from Claude's reply to the "Ask Claude" message. */
export type ClaudeAnswer = {
  songId: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  trackNumber: number | null;
  trackTotal: number | null;
  discNumber: number | null;
  year: number | null;
  /** Only used to fetch the cover from the Cover Art Archive; never written into the file. */
  releaseId: string | null;
  sure: boolean;
  note: string | null;
};

/** MusicBrainz ids, written into the file the way Picard does, so Picard and other tools recognise the song. */
export type MusicBrainzIds = {
  recordingId: string;
  releaseId: string;
  releaseGroupId: string;
  releaseTrackId: string | null;
  artistIds: string[];
  albumArtistIds: string[];
};

/** What the app suggests for a song, from AcoustID and MusicBrainz. */
export type Suggestion = {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  trackNumber: number | null;
  trackTotal: number | null;
  discNumber: number | null;
  year: number | null;
  compilation: boolean;
  /** "Album", "Single", "EP", "Album · Soundtrack"… */
  releaseType: string;
  /** A cover was found; shown at cover://suggestion/<song id>. */
  hasCover: boolean;
  /** Where the suggestion comes from: the sound (AcoustID + MusicBrainz) or Claude's reply. */
  source: 'acoustid' | 'claude';
  /** How closely the sound matched, 0–1; null for Claude's suggestions. */
  score: number | null;
  /** false when something doesn't add up; `doubt` says what. Unsure suggestions start unticked. */
  sure: boolean;
  doubt: string | null;
  /** Written into the file on apply; null for Claude's suggestions (ids from a chat aren't trusted). */
  musicbrainz: MusicBrainzIds | null;
};

export type Identification = {
  songId: string;
  status: 'found' | 'not-found' | 'error';
  suggestion: Suggestion | null;
  /** For 'not-found' and 'error': what happened, in plain words. */
  message: string | null;
};

export type IdentifyRun =
  | { ok: true; results: Identification[]; cancelled: boolean }
  | { ok: false; problem: 'no-key' | 'bad-key' | 'no-fpcalc' | 'no-scan'; message: string };

export type IdentifyProgress = { done: number; total: number; result: Identification | null };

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
  /** Plain or LRC text; empty removes the lyrics, undefined leaves them as they are. */
  lyrics?: string;
  /**
   * Only from an identified suggestion: the MusicBrainz ids to write. When the release
   * changes, the old release's barcode, catalog number and label are removed.
   */
  musicbrainz?: MusicBrainzIds;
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
  /** Has the ReplayGain tags that the phone's "Even volume" reads. */
  loudnessMeasured: boolean;
  /** "synced" lyrics have a time for each line. */
  lyrics: 'none' | 'plain' | 'synced';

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
