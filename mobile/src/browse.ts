/**
 * Sorting songs and grouping them into albums and artists. Pure functions with
 * no app imports, so they can be tested on their own.
 */

/** The song fields used here (a subset of `Track`). */
export type BrowsableSong = {
  id: string;
  uri: string;
  title: string;
  artist: string | null;
  album: string | null;
  trackNo: number | null;
  discNo: number | null;
  addedAt: number | null;
};

export type SongSort = 'title' | 'artist' | 'album' | 'added';

export const SONG_SORT_LABEL: Record<SongSort, string> = {
  title: 'Title',
  artist: 'Artist',
  album: 'Album',
  added: 'Date added',
};

export type Album<T extends BrowsableSong = BrowsableSong> = {
  /** Stable identifier for this album within the library. */
  key: string;
  name: string;
  /** The artist, or "Various artists" when the songs have several. */
  artist: string;
  /** Songs in album order (disc, then track number, then title). */
  songs: T[];
};

export type Artist<T extends BrowsableSong = BrowsableSong> = {
  key: string;
  name: string;
  /** Songs grouped by album, in album order. */
  songs: T[];
  albumCount: number;
};

const UNKNOWN_ARTIST = 'Unknown artist';

const compareText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Text first, then empty values last. */
function compareOptional(a: string | null, b: string | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return compareText(a, b);
}

/** Disc, then track number (songs without one after those with), then title. */
function compareAlbumOrder(a: BrowsableSong, b: BrowsableSong): number {
  return (
    (a.discNo ?? 1) - (b.discNo ?? 1) ||
    (a.trackNo ?? Number.MAX_SAFE_INTEGER) - (b.trackNo ?? Number.MAX_SAFE_INTEGER) ||
    compareText(a.title, b.title)
  );
}

/** Returns a new, sorted array. */
export function sortSongs<T extends BrowsableSong>(songs: T[], sort: SongSort): T[] {
  const result = songs.slice();
  switch (sort) {
    case 'title':
      return result.sort((a, b) => compareText(a.title, b.title));
    case 'artist':
      return result.sort(
        (a, b) => compareOptional(a.artist, b.artist) || compareOptional(a.album, b.album) || compareAlbumOrder(a, b),
      );
    case 'album':
      return result.sort((a, b) => compareOptional(a.album, b.album) || compareAlbumOrder(a, b));
    case 'added':
      // Newest first; songs with no date at the end.
      return result.sort(
        (a, b) => (b.addedAt ?? -Infinity) - (a.addedAt ?? -Infinity) || compareText(a.title, b.title),
      );
  }
}

/** The spelling used by most songs in a group, e.g. "KoruSe" over "Koruse". */
function mostCommon(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]))[0][0];
}

/**
 * Albums, by album name (ignoring case and accents). Songs without an album
 * tag are left out. Sorted by name.
 */
export function groupAlbums<T extends BrowsableSong>(songs: T[]): Album<T>[] {
  const groups = new Map<string, T[]>();
  for (const song of songs) {
    if (!song.album) continue;
    const key = fold(song.album);
    const list = groups.get(key);
    if (list) list.push(song);
    else groups.set(key, [song]);
  }
  const albums: Album<T>[] = [];
  for (const [key, list] of groups) {
    const artists = new Set(list.map((s) => s.artist && fold(primaryArtist(s.artist))).filter(Boolean));
    albums.push({
      key: `album:${key}`,
      name: mostCommon(list.map((s) => s.album!)),
      artist:
        artists.size > 1
          ? 'Various artists'
          : artists.size === 1
            ? mostCommon(list.filter((s) => s.artist).map((s) => primaryArtist(s.artist!)))
            : UNKNOWN_ARTIST,
      songs: list.slice().sort(compareAlbumOrder),
    });
  }
  return albums.sort((a, b) => compareText(a.name, b.name));
}

/** "Avicii feat. Aloe Blacc" -> "Avicii". Used to name an album's artist. */
function primaryArtist(artist: string): string {
  return artist.split(FEATURING)[0].trim() || artist;
}

const FEATURING = /\s+(?:feat\.?|ft\.?|featuring)\s+/i;
const JOINERS = /\s*(?:,|&|\/|;)\s*/;

/**
 * Splits an artist tag into the artists it names. "feat." always splits.
 * "&", ",", "/" and ";" split only when one of the names also appears on its own
 * in the library, so a band like "Simon & Garfunkel" stays whole while
 * "KoruSe & ASKAT" counts for KoruSe.
 */
export function splitArtists(artist: string, known: Set<string>): string[] {
  const names: string[] = [];
  for (const part of artist.split(FEATURING)) {
    const pieces = part.split(JOINERS).map((p) => p.trim()).filter(Boolean);
    if (pieces.length > 1 && pieces.some((p) => known.has(fold(p)))) names.push(...pieces);
    else if (part.trim()) names.push(part.trim());
  }
  return names.length > 0 ? names : [artist];
}

/** Artists, each with every song they appear on. Sorted by name. */
export function groupArtists<T extends BrowsableSong>(songs: T[]): Artist<T>[] {
  // Names that appear as a song's only artist (no "&", "feat." and so on).
  const known = new Set(
    songs
      .map((s) => s.artist?.trim())
      .filter((a): a is string => !!a && !FEATURING.test(a) && !JOINERS.test(a))
      .map(fold),
  );
  const groups = new Map<string, { names: string[]; songs: T[] }>();
  for (const song of songs) {
    const names = song.artist ? splitArtists(song.artist, known) : [UNKNOWN_ARTIST];
    const seen = new Set<string>();
    for (const name of names) {
      const key = fold(name);
      if (seen.has(key)) continue;
      seen.add(key);
      const group = groups.get(key);
      if (group) {
        group.names.push(name);
        group.songs.push(song);
      } else {
        groups.set(key, { names: [name], songs: [song] });
      }
    }
  }
  const artists: Artist<T>[] = [];
  for (const [key, group] of groups) {
    const ordered = group.songs
      .slice()
      .sort((a, b) => compareOptional(a.album, b.album) || compareAlbumOrder(a, b));
    artists.push({
      key: `artist:${key}`,
      name: mostCommon(group.names),
      songs: ordered,
      albumCount: new Set(ordered.map((s) => s.album && fold(s.album)).filter(Boolean)).size,
    });
  }
  // "Unknown artist" goes last.
  return artists.sort(
    (a, b) => Number(a.name === UNKNOWN_ARTIST) - Number(b.name === UNKNOWN_ARTIST) || compareText(a.name, b.name),
  );
}
