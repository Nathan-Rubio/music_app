/**
 * Finding lyrics on LRCLIB (https://lrclib.net), a free community service that needs no key.
 * Only the song's title and artist are sent.
 *
 * No electron import here, so this can be tested with plain Node.js.
 */

const USER_AGENT = 'OfflineMusicDesktop/0.1 (personal music tagger)';
/** Timed lyrics only fit a recording of the same length; in another version they'd drift. */
const SAME_RECORDING_SEC = 3;

export type LyricsQuery = { title: string; artist: string; durationSec: number | null };

export type FoundLyrics =
  /** LRC text ("[00:12.34]line") when timed, plain lines otherwise. */
  | { kind: 'synced' | 'plain'; text: string }
  | { kind: 'instrumental' };

type Entry = {
  trackName: string | null;
  artistName: string | null;
  duration: number | null;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
};

const TIMED_LINE = /^\s*\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/m;

export const isSynced = (text: string) => TIMED_LINE.test(text);

const withoutFeaturing = (text: string) =>
  text.replace(/\s*[([]\s*(feat|ft|featuring|with)\b[^)\]]*[)\]]/gi, '').replace(/\s+(feat|ft|featuring)\b.*$/i, '').trim();

/** Ignores case, accents and punctuation, in any alphabet. */
const simplify = (text: string) =>
  withoutFeaturing(text).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "A, B & C" → the whole name first, then "A" alone. */
function artistNames(artist: string): string[] {
  const first = withoutFeaturing(artist).split(/\s*(?:[,;/&]|\sx\s|\bvs\.?\s)\s*/i)[0];
  return [...new Set([simplify(artist), simplify(first)])].filter(Boolean);
}

function matches(query: LyricsQuery, entry: Entry): boolean {
  if (simplify(entry.trackName ?? '') !== simplify(query.title) || !simplify(query.title)) return false;
  const theirs = artistNames(entry.artistName ?? '');
  return artistNames(query.artist).some((name) => theirs.includes(name));
}

/** The best lyrics among the search results, or null if none is really this song. */
export function pickLyrics(query: LyricsQuery, entries: Entry[]): FoundLyrics | null {
  const lengthDiff = (e: Entry) =>
    query.durationSec === null || e.duration === null ? Infinity : Math.abs(e.duration - query.durationSec);
  const found = entries.filter((e) => matches(query, e)).sort((a, b) => lengthDiff(a) - lengthDiff(b));
  const sameRecording = found.filter((e) => lengthDiff(e) <= SAME_RECORDING_SEC);

  const synced = sameRecording.find((e) => e.syncedLyrics && isSynced(e.syncedLyrics));
  if (synced) return { kind: 'synced', text: tidy(synced.syncedLyrics!) };
  // The words are the same in other versions of the song, so those will do without the times.
  const plain = found.find((e) => e.plainLyrics?.trim());
  if (plain) return { kind: 'plain', text: tidy(plain.plainLyrics!) };
  return sameRecording.some((e) => e.instrumental) ? { kind: 'instrumental' } : null;
}

const tidy = (text: string) => text.replace(/\r\n?/g, '\n').trim();

/** Lookups start at least this far apart; any faster and the service starts refusing them. */
const GAP_MS = 500;
/** When the next lookup may start. Later than usual if the service asked to slow down. */
let nextStart = 0;

async function waitForTurn(): Promise<void> {
  const now = Date.now();
  const start = Math.max(now, nextStart);
  nextStart = start + GAP_MS;
  if (start > now) await new Promise((r) => setTimeout(r, start - now));
}

async function search(title: string, artist: string): Promise<Entry[]> {
  const url = `https://lrclib.net/api/search?${new URLSearchParams({ track_name: title, artist_name: artist })}`;
  let problem = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, attempt * 1000));
    await waitForTurn();
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
      if (response.ok) return (await response.json()) as Entry[];
      if (response.status === 429) {
        const seconds = Number(response.headers.get('retry-after')) || 5 * (attempt + 1);
        nextStart = Math.max(nextStart, Date.now() + Math.min(seconds, 60) * 1000);
      }
      problem = `The lyrics service answered ${response.status}. Try again later.`;
    } catch {
      problem = "Couldn't reach the lyrics service. Check your connection and try again.";
    }
  }
  throw new Error(problem);
}

export async function findLyrics(query: LyricsQuery): Promise<FoundLyrics | null> {
  const title = withoutFeaturing(query.title) || query.title;
  const mainArtist = withoutFeaturing(query.artist).split(/\s*[,;/&]\s*/)[0];
  const first = pickLyrics(query, await search(title, query.artist));
  if (first || !mainArtist || mainArtist === query.artist) return first;
  return pickLyrics(query, await search(title, mainArtist));
}
