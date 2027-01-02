import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { lyricsToLrc, parseFile, type ILyricsTag } from 'music-metadata';
import type { FolderSummary, LibraryScan, ScanProgress, SongInfo, SongProblem } from '../shared/api';
import { isSynced } from './lyrics';

/** File types the phone app can play. */
export const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wav']);

/** How many files are read at the same time. More doesn't help much on one disk. */
const PARALLEL_READS = 8;

/** Songs whose lengths differ by more than this can't be the same audio, so they aren't compared. */
const DUPLICATE_LENGTH_TOLERANCE_SEC = 2;

export type FoundFile = { path: string; folder: string };

/**
 * Lists every audio file in the folder and every folder inside it.
 * Hidden folders (starting with ".") and folders we aren't allowed to open
 * are skipped instead of stopping the whole scan.
 */
async function findAudioFiles(root: string): Promise<FoundFile[]> {
  const files: FoundFile[] = [];

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // No permission, or the folder vanished mid-scan.
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && AUDIO_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        files.push({ path: full, folder: dir });
      }
    }
  }

  await walk(root);
  return files;
}

/** Runs `task` for every item, at most `limit` at a time, keeping the original order in the result. */
async function mapLimited<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Song id: the path inside the music folder, always with "/" so it looks the same everywhere. */
export function songIdFor(root: string, path: string): string {
  return relative(root, path).split(sep).join('/');
}

function clean(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

// Video leftovers in a title, e.g. "(Official Video)", "[Official Audio]", "(Lyrics)", "(4K Music Video)".
const VIDEO_JUNK = /[([][^)\]]*\b(official|lyrics?|video|audio|visuali[sz]er|4k|hd|hq|youtube|soundtrack)\b[^)\]]*[)\]]/i;
// A YouTube video id in brackets, e.g. "[jUtdUmMo9MI]".
const YOUTUBE_ID = /\[[A-Za-z0-9_-]{11}\]/;

/**
 * True if the title still looks like a downloaded file's name instead of a real song title.
 * A title that matches a tidy file name ("01 Numb.mp3" → "Numb") is fine; that's how
 * taggers like Picard name files.
 */
function titleLooksWrong(title: string, fileName: string): boolean {
  if (VIDEO_JUNK.test(title) || YOUTUBE_ID.test(title)) return true;
  if (AUDIO_EXTENSIONS.has(extname(title).toLowerCase())) return true;
  // The whole "Artist - Title" file name copied into the title.
  const stem = basename(fileName, extname(fileName));
  return title === stem && stem.includes(' - ');
}

export async function readSong(root: string, file: FoundFile): Promise<SongInfo> {
  const fileName = basename(file.path);
  const info = await stat(file.path);
  const base: SongInfo = {
    id: songIdFor(root, file.path),
    fileName,
    folder: songIdFor(root, file.folder),
    type: extname(fileName).slice(1).toLowerCase(),
    sizeBytes: info.size,
    modifiedMs: info.mtimeMs,
    durationSec: null,
    title: null,
    artist: null,
    album: null,
    albumArtist: null,
    trackNumber: null,
    trackTotal: null,
    discNumber: null,
    discTotal: null,
    year: null,
    genre: null,
    compilation: false,
    hasCover: false,
    loudnessMeasured: false,
    lyrics: 'none',
    problems: [],
    duplicateIds: [],
  };

  let metadata;
  try {
    metadata = await parseFile(file.path);
  } catch {
    return { ...base, problems: ['unreadable'] };
  }

  const { common, format } = metadata;
  const lyrics = lyricsText(common.lyrics);
  const song: SongInfo = {
    ...base,
    durationSec: format.duration ?? null,
    title: clean(common.title),
    artist: clean(common.artist),
    album: clean(common.album),
    albumArtist: clean(common.albumArtist),
    trackNumber: common.trackNumber ?? null,
    trackTotal: common.trackTotal ?? null,
    discNumber: common.discNumber ?? null,
    discTotal: common.discTotal ?? null,
    year: common.year ?? null,
    genre: clean(common.genres?.[0]),
    compilation: common.compilation === true,
    hasCover: (common.picture?.length ?? 0) > 0,
    loudnessMeasured: common.replayGainTrackGain !== undefined && common.replayGainTrackPeak !== undefined,
    lyrics: !lyrics ? 'none' : isSynced(lyrics) ? 'synced' : 'plain',
  };

  const problems: SongProblem[] = [];
  if (!song.title) problems.push('no-title');
  else if (titleLooksWrong(song.title, fileName)) problems.push('title-looks-wrong');
  if (!song.artist) problems.push('no-artist');
  if (!song.album) problems.push('no-album');
  if (!song.hasCover) problems.push('no-cover');
  song.problems = problems;
  return song;
}

/**
 * A fingerprint of the audio alone, so two copies of a song count as the same even
 * when their tags or covers differ. For MP3 the tags at the start (ID3v2) and the end
 * (ID3v1) are skipped; other file types are compared whole, so only exact copies match.
 */
async function audioHash(path: string): Promise<string> {
  const data = await readFile(path);
  let start = 0;
  let end = data.length;
  if (extname(path).toLowerCase() === '.mp3') {
    // ID3v2 tags (there can be more than one) start with "ID3" and a 10-byte header.
    while (start + 10 <= end && data.toString('latin1', start, start + 3) === 'ID3') {
      const size = (data[start + 6] << 21) | (data[start + 7] << 14) | (data[start + 8] << 7) | data[start + 9];
      const hasFooter = (data[start + 5] & 0x10) !== 0;
      start += 10 + size + (hasFooter ? 10 : 0);
    }
    // ID3v1 tag: the last 128 bytes, starting with "TAG".
    if (end - start >= 128 && data.toString('latin1', end - 128, end - 125) === 'TAG') end -= 128;
    // Skip padding until the first audio frame (frames start with 0xFF).
    while (start < end && data[start] !== 0xff) start++;
  }
  return createHash('sha1').update(data.subarray(start, end)).digest('hex');
}

/**
 * Finds songs with exactly the same audio. Only songs of about the same length are
 * read and compared, so a big library doesn't mean reading every file twice.
 */
async function markDuplicates(
  root: string,
  songs: SongInfo[],
  onProgress: (done: number, total: number) => void,
): Promise<void> {
  const withLength = songs
    .filter((s) => s.durationSec !== null && !s.problems.includes('unreadable'))
    .sort((a, b) => a.durationSec! - b.durationSec!);

  const candidates = new Set<SongInfo>();
  for (let i = 1; i < withLength.length; i++) {
    if (withLength[i].durationSec! - withLength[i - 1].durationSec! <= DUPLICATE_LENGTH_TOLERANCE_SEC) {
      candidates.add(withLength[i - 1]);
      candidates.add(withLength[i]);
    }
  }

  const list = [...candidates];
  let done = 0;
  onProgress(done, list.length);
  const hashes = await mapLimited(list, PARALLEL_READS, async (song) => {
    let hash: string | null = null;
    try {
      hash = await audioHash(join(root, ...song.id.split('/')));
    } catch {
      // Unreadable right now: leave it out of the comparison.
    }
    onProgress(++done, list.length);
    return hash;
  });

  const byHash = new Map<string, SongInfo[]>();
  list.forEach((song, i) => {
    const hash = hashes[i];
    if (hash) byHash.set(hash, [...(byHash.get(hash) ?? []), song]);
  });
  for (const group of byHash.values()) {
    if (group.length < 2) continue;
    for (const song of group) {
      song.problems.push('duplicate');
      song.duplicateIds = group.filter((other) => other !== song).map((other) => other.id);
    }
  }
}

/** Reads every song in the music folder: tags, cover, length, and what looks wrong. */
export async function scanLibrary(
  root: string,
  onProgress: (progress: ScanProgress) => void = () => {},
): Promise<LibraryScan> {
  onProgress({ stage: 'finding', done: 0, total: 0 });
  const files = await findAudioFiles(root);

  let done = 0;
  onProgress({ stage: 'reading', done, total: files.length });
  const songs = await mapLimited(files, PARALLEL_READS, async (file) => {
    const song = await readSong(root, file).catch(
      // The file vanished or can't be opened between listing and reading it.
      (): SongInfo => ({
        id: songIdFor(root, file.path),
        fileName: basename(file.path),
        folder: songIdFor(root, dirname(file.path)),
        type: extname(file.path).slice(1).toLowerCase(),
        sizeBytes: 0,
        modifiedMs: 0,
        durationSec: null,
        title: null,
        artist: null,
        album: null,
        albumArtist: null,
        trackNumber: null,
        trackTotal: null,
        discNumber: null,
        discTotal: null,
        year: null,
        genre: null,
        compilation: false,
        hasCover: false,
        loudnessMeasured: false,
        lyrics: 'none',
        problems: ['unreadable'],
        duplicateIds: [],
      }),
    );
    onProgress({ stage: 'reading', done: ++done, total: files.length });
    return song;
  });

  await markDuplicates(root, songs, (d, total) => onProgress({ stage: 'duplicates', done: d, total }));

  return { folder: root, songs, summary: summarize(songs) };
}

function summarize(songs: SongInfo[]): FolderSummary {
  const folders = new Set(songs.map((s) => s.folder));
  const byType: Record<string, number> = {};
  for (const s of songs) byType[s.type] = (byType[s.type] ?? 0) + 1;
  return {
    songs: songs.length,
    subfolders: [...folders].filter((f) => f !== '').length,
    inMainFolder: folders.has(''),
    byType,
  };
}

/** Timed lyrics as LRC text, other lyrics as they are, "" if there are none. Timed ones win. */
function lyricsText(entries: ILyricsTag[] | undefined): string {
  for (const entry of entries ?? []) {
    const lrc = entry.syncText.length > 0 ? lyricsToLrc(entry) : undefined;
    if (lrc) return lrc;
  }
  return entries?.find((e) => e.text?.trim())?.text?.trim() ?? '';
}

export async function readLyrics(path: string): Promise<string> {
  return lyricsText((await parseFile(path)).common.lyrics);
}

/** The embedded cover of one song, or null if it has none or can't be read. */
export async function readCover(path: string): Promise<{ data: Uint8Array; mimeType: string } | null> {
  try {
    const { common } = await parseFile(path);
    const pictures = common.picture ?? [];
    // Prefer the front cover when a file has several pictures.
    const picture = pictures.find((p) => p.type?.toLowerCase().includes('front')) ?? pictures[0];
    if (!picture) return null;
    const mimeType = picture.format.includes('/') ? picture.format : `image/${picture.format}`;
    return { data: picture.data, mimeType };
  } catch {
    return null;
  }
}
