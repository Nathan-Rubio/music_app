/** The parts of a song its key is built from. */
export type KeyedSong = {
  id: string;
  mediaId: string;
  filename: string | null;
  durationMs: number | null;
};

/**
 * Gives every song its stable key: "file:" + the lower-cased file name. Songs
 * that share a file name (in different folders) also get their length, and
 * if that still clashes, Android's media ID.
 */
export function assignKeys<T extends KeyedSong>(tracks: T[]): T[] {
  const base = (t: T) => `file:${(t.filename ?? `id-${t.mediaId}`).toLowerCase()}`;
  const withLength = (t: T) => `${base(t)}|${t.durationMs == null ? '?' : Math.round(t.durationMs / 1000)}`;
  const count = (keyOf: (t: T) => string) => {
    const n = new Map<string, number>();
    for (const t of tracks) n.set(keyOf(t), (n.get(keyOf(t)) ?? 0) + 1);
    return n;
  };
  const baseCount = count(base);
  const lengthCount = count(withLength);
  return tracks.map((t) => {
    let id = base(t);
    if (baseCount.get(id)! > 1) {
      id = withLength(t);
      if (lengthCount.get(id)! > 1) id = `${id}|${t.mediaId}`;
    }
    return { ...t, id };
  });
}
