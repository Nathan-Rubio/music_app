import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SongInfo } from '../../shared/api';

/** The file's change time in the address makes the app fetch a fresh cover after the file changes. */
export const coverUrl = (song: SongInfo) => `cover://song/${encodeURIComponent(song.id)}?v=${Math.round(song.modifiedMs)}`;
const soundUrl = (song: SongInfo) => `song://play/${encodeURIComponent(song.id)}?v=${Math.round(song.modifiedMs)}`;

export type Player = {
  song: SongInfo | null;
  playing: boolean;
  time: number;
  duration: number;
  volume: number;
  error: string | null;
  hasNext: boolean;
  /** Plays a song and continues with the ones after it in `list`; pauses or resumes the current one. */
  toggle: (song: SongInfo, list: SongInfo[]) => void;
  togglePlay: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  stop: () => void;
};

/** Plays songs from the list. `songs` is the whole library, so edited titles and covers show up. */
export function usePlayer(songs: SongInfo[]): Player {
  const [audio] = useState(() => new Audio());
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [error, setError] = useState<string | null>(null);
  /** The songs in the order they were listed when playing started. */
  const [queue, setQueue] = useState<string[]>([]);

  const byId = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);
  const song = currentId ? byId.get(currentId) ?? null : null;
  const playable = useCallback((id: string) => !(byId.get(id)?.problems.includes('unreadable') ?? true), [byId]);
  const at = currentId ? queue.indexOf(currentId) : -1;
  const nextId = at >= 0 ? queue.slice(at + 1).find(playable) : undefined;
  const previousId = at > 0 ? queue.slice(0, at).findLast(playable) : undefined;

  const start = useCallback(
    (id: string) => {
      const target = byId.get(id);
      if (!target) return;
      setCurrentId(id);
      setError(null);
      setTime(0);
      setDuration(target.durationSec ?? 0);
      audio.src = soundUrl(target);
      // A refusal to play also arrives as the "error" event; switching songs quickly isn't one.
      audio.play().catch(() => {});
    },
    [audio, byId],
  );

  const stop = useCallback(() => {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    setCurrentId(null);
    setError(null);
  }, [audio]);

  const togglePlay = useCallback(() => {
    if (audio.paused) audio.play().catch(() => {});
    else audio.pause();
  }, [audio]);

  const next = useCallback(() => void (nextId && start(nextId)), [nextId, start]);
  const seek = useCallback(
    (seconds: number) => {
      audio.currentTime = seconds;
      setTime(seconds);
    },
    [audio],
  );
  // Like most players: back to the start first, then to the song before.
  const previous = useCallback(() => {
    if (audio.currentTime > 3 || !previousId) seek(0);
    else start(previousId);
  }, [audio, previousId, seek, start]);

  const onEnded = useRef(next);
  onEnded.current = next;
  useEffect(() => {
    const events: [string, () => void][] = [
      ['play', () => setPlaying(true)],
      ['pause', () => setPlaying(false)],
      ['timeupdate', () => setTime(audio.currentTime)],
      ['durationchange', () => Number.isFinite(audio.duration) && setDuration(audio.duration)],
      ['ended', () => onEnded.current()],
      [
        'error',
        () => {
          if (!audio.getAttribute('src')) return; // Stopped, not broken.
          setPlaying(false);
          setError("This song can't be played. The file may be damaged or gone.");
        },
      ],
    ];
    for (const [name, listener] of events) audio.addEventListener(name, listener);
    return () => {
      for (const [name, listener] of events) audio.removeEventListener(name, listener);
      audio.pause();
    };
  }, [audio]);

  // The keyboard's media keys, and the song shown by Windows next to the volume.
  useEffect(() => {
    const session = navigator.mediaSession;
    session.metadata = song ? new MediaMetadata({ title: song.title ?? song.fileName, artist: song.artist ?? '', album: song.album ?? '' }) : null;
    session.setActionHandler('previoustrack', song ? previous : null);
    session.setActionHandler('nexttrack', song && nextId ? next : null);
  }, [song, previous, next, nextId]);

  return {
    song,
    playing,
    time,
    duration,
    volume,
    error,
    hasNext: nextId !== undefined,
    toggle: (target, list) => {
      if (target.id === currentId && !error) return togglePlay();
      setQueue(list.map((s) => s.id));
      start(target.id);
    },
    togglePlay,
    next,
    previous,
    seek,
    setVolume: (value) => {
      audio.volume = value;
      setVolumeState(value);
    },
    stop,
  };
}
