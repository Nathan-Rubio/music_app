import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createAudioPlaylist,
  setAudioModeAsync,
  type AudioPlaylist,
  type AudioPlaylistLoopMode,
} from 'expo-audio';
import { scanMusic, shuffled, type Track } from '../library';
import { getSetting, setSetting } from '../db';
import { getArtwork } from '../artwork';

export type RepeatMode = 'all' | 'one' | 'off';

type PlayerContextValue = {
  // Library
  tracks: Track[];
  scanning: boolean;
  scanError: string | null;
  rescan: () => Promise<void>;

  // Playback
  /** The native playlist currently loaded. Changes when a new queue starts. */
  playlist: AudioPlaylist;
  /** Songs in the order they'll play (already shuffled if shuffle is on). */
  queue: Track[];
  currentTrack: Track | null;
  /** Where the queue came from, e.g. "All songs" or a playlist name. */
  queueLabel: string | null;
  shuffle: boolean;
  repeat: RepeatMode;

  /** Start playing `context` at `startIndex`. `key` identifies the source ("all", "playlist:3"). */
  playFrom: (context: Track[], startIndex: number, key: string, label: string) => void;
  /** Turn shuffle on and play `context` in random order. */
  shufflePlay: (context: Track[], key: string, label: string) => void;
  togglePlay: () => void;
  next: () => void;
  /** Restarts the song if more than 3s in, otherwise goes to the previous song. */
  previous: () => void;
  seekTo: (seconds: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
};

const PlayerContext = createContext<PlayerContextValue | null>(null);

const LOCK_SCREEN_OPTIONS = {
  showNextTrack: true,
  showPreviousTrack: true,
  showSeekForward: false,
  showSeekBackward: false,
};

const LOOP_FOR: Record<RepeatMode, AudioPlaylistLoopMode> = { all: 'all', one: 'single', off: 'none' };
const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { all: 'one', one: 'off', off: 'all' };

/**
 * Owns the music library and the player.
 *
 * Playback runs in a native playlist (Android's ExoPlayer inside a foreground
 * service), so music continues, and advances to the next song, while the app is
 * in the background. Starting a new queue (another playlist, or toggling
 * shuffle) builds a fresh native playlist in the new order.
 */
export function PlayerProvider({ children }: { children: React.ReactNode }) {
  // ---- Library ----
  const [tracks, setTracks] = useState<Track[]>([]);
  const [scanning, setScanning] = useState(true);
  const [scanError, setScanError] = useState<string | null>(null);

  const rescan = useCallback(async () => {
    setScanning(true);
    setScanError(null);
    try {
      setTracks(await scanMusic());
    } catch (e) {
      setScanError(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    rescan();
  }, [rescan]);

  // ---- Settings ----
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('all');
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeat);
  shuffleRef.current = shuffle;
  repeatRef.current = repeat;

  useEffect(() => {
    (async () => {
      try {
        const [s, r] = await Promise.all([getSetting('shuffle'), getSetting('repeat')]);
        if (s != null) setShuffle(s === '1');
        if (r === 'all' || r === 'one' || r === 'off') setRepeat(r);
      } catch (e) {
        console.warn('Failed to load settings', e);
      }
    })();

    // Keep playing in the background; pause other apps' audio (and ours during calls).
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch((e) => console.warn('Failed to set audio mode', e));
  }, []);

  // ---- Playback ----
  const [playlist, setPlaylist] = useState<AudioPlaylist>(() =>
    createAudioPlaylist({ sources: [], loop: 'all' }),
  );
  const [queue, setQueue] = useState<Track[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number | null>(null);
  const [queueLabel, setQueueLabel] = useState<string | null>(null);

  // Refs mirror state so callbacks always see the latest values.
  const playlistRef = useRef(playlist);
  const queueRef = useRef(queue);
  const currentIndexRef = useRef(currentIndex);
  /** The source list in its original (unshuffled) order, and its key. */
  const contextRef = useRef<{ key: string; tracks: Track[] } | null>(null);
  playlistRef.current = playlist;
  queueRef.current = queue;
  currentIndexRef.current = currentIndex;

  // Release the native player when the app closes.
  useEffect(() => () => playlistRef.current.release(), []);

  /** Replace the native playlist with `order`, starting at `index`. */
  const loadQueue = useCallback(
    (order: Track[], index: number, options: { seconds?: number; autoplay?: boolean } = {}) => {
      const old = playlistRef.current;
      old.pause();

      const next = createAudioPlaylist({
        sources: order.map((t) => t.uri),
        loop: LOOP_FOR[repeatRef.current],
      });
      if (index > 0) next.skipTo(index);
      if (options.seconds) next.seekTo(options.seconds).catch(() => {});
      if (options.autoplay !== false) next.play();

      // Hand the lock screen / notification over to the new playlist. The order
      // matters: the old one must let go first, because clearing tears down
      // whichever playlist the service currently shows. On Android this also
      // keeps the foreground service running, which background playback needs.
      old.clearLockScreenControls();
      next.setActiveForLockScreen(true, metadataFor(order[index]), LOCK_SCREEN_OPTIONS);
      old.destroy();
      // Free the old native player once the UI has switched to the new one.
      setTimeout(() => old.release(), 1000);

      playlistRef.current = next;
      queueRef.current = order;
      currentIndexRef.current = index;
      setPlaylist(next);
      setQueue(order);
      setCurrentIndex(index);
      showArtworkOnLockScreen(next, order[index], () => queueRef.current[currentIndexRef.current ?? -1]);
    },
    [],
  );

  // Follow song changes made outside our buttons (song ended, lock screen,
  // headphones) and update the lock screen info.
  useEffect(() => {
    const sub = playlist.addListener('trackChanged', ({ currentIndex: index }) => {
      currentIndexRef.current = index;
      setCurrentIndex(index);
      const track = queueRef.current[index];
      if (track) {
        playlist.updateLockScreenMetadata(metadataFor(track));
        showArtworkOnLockScreen(playlist, track, () => queueRef.current[currentIndexRef.current ?? -1]);
      }
    });
    return () => {
      try {
        sub.remove();
      } catch {
        // Already released.
      }
    };
  }, [playlist]);

  const playFrom = useCallback(
    (context: Track[], startIndex: number, key: string, label: string) => {
      const start = context[startIndex];
      if (!start) return;
      setQueueLabel(label);

      // Same list already loaded: just jump to the song (no rebuild, no gap).
      const current = contextRef.current;
      if (current && current.key === key && sameTracks(current.tracks, context)) {
        const index = queueRef.current.findIndex((t) => t.id === start.id);
        if (index >= 0) {
          const p = playlistRef.current;
          p.skipTo(index);
          p.play();
          currentIndexRef.current = index;
          setCurrentIndex(index);
          return;
        }
      }

      contextRef.current = { key, tracks: context };
      if (shuffleRef.current) {
        loadQueue([start, ...shuffled(context.filter((t) => t.id !== start.id))], 0);
      } else {
        loadQueue(context, startIndex);
      }
    },
    [loadQueue],
  );

  const shufflePlay = useCallback(
    (context: Track[], key: string, label: string) => {
      if (context.length === 0) return;
      setShuffle(true);
      shuffleRef.current = true;
      setSetting('shuffle', '1').catch(() => {});
      setQueueLabel(label);
      contextRef.current = { key, tracks: context };
      loadQueue(shuffled(context), 0);
    },
    [loadQueue],
  );

  const togglePlay = useCallback(() => {
    const p = playlistRef.current;
    if (p.playing) p.pause();
    else p.play();
  }, []);

  const next = useCallback(() => playlistRef.current.next(), []);

  const previous = useCallback(() => {
    const p = playlistRef.current;
    if (p.currentTime > 3) p.seekTo(0).catch(() => {});
    else p.previous();
  }, []);

  const seekTo = useCallback((seconds: number) => {
    playlistRef.current.seekTo(seconds).catch(() => {});
  }, []);

  const toggleShuffle = useCallback(() => {
    const enabled = !shuffleRef.current;
    shuffleRef.current = enabled;
    setShuffle(enabled);
    setSetting('shuffle', enabled ? '1' : '0').catch(() => {});

    // Re-order what's playing, keeping the current song and position.
    const context = contextRef.current;
    const index = currentIndexRef.current;
    const current = index != null ? queueRef.current[index] : undefined;
    if (!context || !current) return;

    const p = playlistRef.current;
    const position = { seconds: p.currentTime, autoplay: p.playing };
    if (enabled) {
      loadQueue([current, ...shuffled(context.tracks.filter((t) => t.id !== current.id))], 0, position);
    } else {
      const originalIndex = context.tracks.findIndex((t) => t.id === current.id);
      loadQueue(context.tracks, Math.max(originalIndex, 0), position);
    }
  }, [loadQueue]);

  const cycleRepeat = useCallback(() => {
    const mode = NEXT_REPEAT[repeatRef.current];
    repeatRef.current = mode;
    setRepeat(mode);
    playlistRef.current.loop = LOOP_FOR[mode];
    setSetting('repeat', mode).catch(() => {});
  }, []);

  const currentTrack = currentIndex != null ? queue[currentIndex] ?? null : null;

  const value = useMemo<PlayerContextValue>(
    () => ({
      tracks,
      scanning,
      scanError,
      rescan,
      playlist,
      queue,
      currentTrack,
      queueLabel,
      shuffle,
      repeat,
      playFrom,
      shufflePlay,
      togglePlay,
      next,
      previous,
      seekTo,
      toggleShuffle,
      cycleRepeat,
    }),
    [
      tracks, scanning, scanError, rescan, playlist, queue, currentTrack, queueLabel, shuffle, repeat,
      playFrom, shufflePlay, togglePlay, next, previous, seekTo, toggleShuffle, cycleRepeat,
    ],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const value = useContext(PlayerContext);
  if (!value) throw new Error('usePlayer must be used inside <PlayerProvider>');
  return value;
}

function metadataFor(track: Track | undefined) {
  if (!track) return {};
  return {
    title: track.title,
    artist: track.artist ?? 'Unknown artist',
    albumTitle: track.album ?? undefined,
  };
}

/** Loads the cover in the background and adds it to the lock screen if the song is still current. */
function showArtworkOnLockScreen(
  playlist: AudioPlaylist,
  track: Track | undefined,
  getCurrent: () => Track | undefined,
) {
  if (!track) return;
  getArtwork(track.uri, 512).then((artworkUrl) => {
    if (!artworkUrl || getCurrent()?.id !== track.id) return;
    try {
      playlist.updateLockScreenMetadata({ ...metadataFor(track), artworkUrl });
    } catch {
      // The playlist was replaced in the meantime.
    }
  });
}

function sameTracks(a: Track[], b: Track[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i].id !== b[i].id) return false;
  return true;
}
