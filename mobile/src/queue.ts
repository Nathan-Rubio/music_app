import type { Track } from './library';
import type { RepeatMode } from './player/PlayerContext';

/** The parts of a song the queue logic needs. */
type Queued = { id: string };

/** The songs either side of the current one, as the player will actually skip to them. */
export function neighbours<T extends Queued>(queue: T[], current: T | null, repeat: RepeatMode): { previous: T | null; next: T | null } {
  const index = current ? queue.findIndex((t) => t.id === current.id) : -1;
  if (index < 0) return { previous: null, next: null };
  // With "Repeat all" the player wraps around the ends of the queue.
  const wrap = repeat === 'all' && queue.length > 1;
  return {
    previous: index > 0 ? queue[index - 1] : wrap ? queue[queue.length - 1] : null,
    next: index < queue.length - 1 ? queue[index + 1] : wrap ? queue[0] : null,
  };
}

export type QueueEdit = { type: 'replace' | 'remove'; index: number };

/**
 * Brings a queue up to date after the library changed: retagged files get their
 * new details and address, and deleted songs are dropped.
 *
 * `edits` are the matching changes for the native playlist, last one first so
 * that earlier positions stay valid. The song at `currentIndex` keeps its old
 * address, and deleted songs before it stay, so playback isn't disturbed; call
 * again when the song changes.
 */
export function refreshQueue(
  queue: Track[],
  currentIndex: number,
  byId: Map<string, Track>,
): { queue: Track[]; edits: QueueEdit[] } {
  const result: Track[] = [];
  const edits: QueueEdit[] = [];
  queue.forEach((old, index) => {
    const now = byId.get(old.id);
    if (!now) {
      if (index > currentIndex) edits.unshift({ type: 'remove', index });
      else result.push(old);
    } else if (now.uri === old.uri) {
      result.push(now);
    } else if (index === currentIndex) {
      result.push({ ...now, uri: old.uri });
    } else {
      result.push(now);
      edits.unshift({ type: 'replace', index });
    }
  });
  return { queue: result, edits };
}
