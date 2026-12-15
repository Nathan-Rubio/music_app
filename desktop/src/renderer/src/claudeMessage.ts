import type { ClaudeAnswer, SongInfo } from '../../shared/api';

/**
 * "Ask Claude": for songs Identify couldn't recognise, the app writes a message to paste into
 * the Claude app (free with your Claude plan), and reads back Claude's reply, which ends with
 * a JSON block in the format the message asks for.
 */

/** The songs as numbered in the message; the reply refers to them by number. */
export type AskedSong = { n: number; songId: string; fileName: string };

function length(seconds: number | null): string {
  if (!seconds) return 'unknown length';
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const quoted = (value: string | null) => (value ? JSON.stringify(value) : '—');

export function buildClaudeMessage(songs: SongInfo[]): { text: string; asked: AskedSong[] } {
  const asked = songs.map((song, i) => ({ n: i + 1, songId: song.id, fileName: song.fileName }));
  const lines = songs.map(
    (song, i) =>
      `${i + 1}. File "${song.id}" · ${length(song.durationSec)} · now tagged: title ${quoted(song.title)}, ` +
      `artist ${quoted(song.artist)}, album ${quoted(song.album)}`,
  );
  const example = JSON.stringify(
    {
      n: 1,
      file: songs[0]?.fileName ?? 'song.mp3',
      title: 'Song title',
      artist: 'Artist',
      album: 'Album',
      albumArtist: 'Album artist',
      track: 1,
      trackTotal: 10,
      disc: null,
      year: 2015,
      musicbrainzReleaseId: null,
      sure: true,
      note: null,
    },
    null,
    0,
  );

  const text = `I'm fixing the tags of my music files. The songs below couldn't be identified automatically by their sound. Please find the correct title, artist and album for each one.

- Look them up (MusicBrainz, Discogs, Bandcamp, the artist's pages, streaming sites) rather than guessing from the name alone.
- Prefer the original studio album, EP or single over compilations, soundtracks or "best of" albums, unless the song only came out there.
- File names often carry leftovers from videos, like "(Official Video)", "(Lyrics)" or "[4K]". Leave those out of the title.
- Use the length to tell versions apart (radio edit, extended, slowed, remix).
- If you're not sure about a song, set "sure" to false and say why in "note". Leave out songs you can't find at all.

Songs:
${lines.join('\n')}

End your reply with one JSON code block: a list with one entry per song you found, using the song's number as "n" and its file name as "file". Use null for anything you don't know. For example:

\`\`\`json
[
  ${example}
]
\`\`\`

"albumArtist" is the album's main artist (often the same as the artist). "musicbrainzReleaseId" is the release's id from musicbrainz.org, only if you found that exact release; it's used to fetch the cover.`;
  return { text, asked };
}

export type ReadReply = {
  answers: ClaudeAnswer[];
  /** Entries that couldn't be used, in plain words. */
  problems: string[];
  /** Asked songs the reply has no answer for. */
  unanswered: AskedSong[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The JSON list in Claude's reply: the last ```json block, or else the outermost [ … ]. */
function findJson(reply: string): unknown {
  const blocks = [...reply.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/gi)].map((m) => m[1]);
  const candidates = [...blocks.reverse()];
  const first = reply.indexOf('[');
  const last = reply.lastIndexOf(']');
  if (first >= 0 && last > first) candidates.push(reply.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate.trim());
      if (Array.isArray(value)) return value;
      if (value && typeof value === 'object' && Array.isArray((value as { songs?: unknown }).songs)) {
        return (value as { songs: unknown[] }).songs;
      }
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error(
    "Couldn't find the list in the reply. Copy Claude's whole answer, including the part in the code block.",
  );
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 300) : '';
}

function whole(value: unknown, min: number, max: number): number | null {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function readClaudeReply(reply: string, asked: AskedSong[]): ReadReply {
  const list = findJson(reply) as unknown[];
  const byNumber = new Map(asked.map((a) => [a.n, a]));
  const answers = new Map<string, ClaudeAnswer>();
  const problems: string[] = [];

  list.forEach((item, index) => {
    const entry = (item ?? {}) as Record<string, unknown>;
    const n = whole(entry.n, 1, asked.length);
    const song = n === null ? undefined : byNumber.get(n);
    const label = `Entry ${index + 1}`;
    if (!song) {
      problems.push(`${label}: no song number ${String(entry.n)} was asked about.`);
      return;
    }
    const file = text(entry.file);
    if (file && !sameName(file, song.fileName) && !sameName(file, song.songId)) {
      problems.push(`${label}: number ${n} is "${song.fileName}", but the reply says "${file}". Skipped, to be safe.`);
      return;
    }
    const title = text(entry.title);
    const artist = text(entry.artist);
    if (!title || !artist) {
      problems.push(`${song.fileName}: the reply has no title or artist.`);
      return;
    }
    const album = text(entry.album);
    const releaseId = text(entry.musicbrainzReleaseId);
    answers.set(song.songId, {
      songId: song.songId,
      title,
      artist,
      album,
      albumArtist: album ? text(entry.albumArtist) || artist : '',
      trackNumber: whole(entry.track, 1, 999),
      trackTotal: whole(entry.trackTotal, 1, 999),
      discNumber: whole(entry.disc, 1, 99),
      year: whole(entry.year, 1000, 2999),
      releaseId: UUID.test(releaseId) ? releaseId.toLowerCase() : null,
      sure: entry.sure === true,
      note: text(entry.note) || null,
    });
  });

  return {
    answers: [...answers.values()],
    problems,
    unanswered: asked.filter((a) => !answers.has(a.songId)),
  };
}
