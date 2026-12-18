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
