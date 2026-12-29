import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  createAudioPlaylist,
  setAudioModeAsync,
  type AudioPlaylist,
  type AudioPlaylistLoopMode,
} from 'expo-audio';
import { scanMusic, shuffled, type Track } from '../library';
import { getHiddenTrackIds, getSetting, onTrackIdsMigrated, setSetting, setTrackHidden } from '../db';
import { forgetArtwork, getArtwork } from '../artwork';
import { refreshQueue } from '../queue';
import { NO_EFFECTS, parseEffects, pitchOf, type Effects } from '../effects';
import { FLAT_EQ, parseEq, type Equalizer } from '../equalizer';
import { AudioEffects } from '../../modules/audio-effects';
import { MusicScanner } from '../../modules/music-scanner';

export type RepeatMode = 'all' | 'one' | 'off';

type PlayerContextValue = {
  // Library
  /** Songs shown in the app (hidden songs excluded). */
  tracks: Track[];
  /** Songs the user hid, most recently hidden first. */
  hiddenTracks: Track[];
  hideTrack: (trackId: string) => Promise<void>;
  unhideTrack: (trackId: string) => Promise<void>;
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
  /** Always goes to the previous song (used when swiping the cover). */
  previousTrack: () => void;
  seekTo: (seconds: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;

  sleepTimer: SleepTimer | null;
  /** Minutes until the music fades out, the end of the song, or null to turn it off. */
  setSleepTimer: (after: number | 'endOfSong' | null) => void;
};

/** When the music will pause by itself: a time (ms since 1970), or the end of the song. */
export type SleepTimer = { endsAt: number } | 'endOfSong';

type EffectsContextValue = {
  /** Speed, reverb and bass. Kept for every song until changed. */
  effects: Effects;
  setEffects: (effects: Effects) => void;
  equalizer: Equalizer;
  setEqualizer: (equalizer: Equalizer) => void;
  /** Play every song at a similar volume (only songs with loudness tags). */
  evenVolume: boolean;
  setEvenVolume: (on: boolean) => void;
};

const PlayerContext = createContext<PlayerContextValue | null>(null);
/** Separate, because it changes many times per second while dragging the effects pad. */
const EffectsContext = createContext<EffectsContextValue | null>(null);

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
  const [allTracks, setAllTracks] = useState<Track[]>([]);
  const [hiddenIds, setHiddenIds] = useState<string[] | null>(null);
  const [scanning, setScanning] = useState(true);
  const [scanError, setScanError] = useState<string | null>(null);
  /** True once the first scan has finished (successfully or not). */
  const [scannedOnce, setScannedOnce] = useState(false);

  const rescan = useCallback(async () => {
    setScanning(true);
    setScanError(null);
    try {
      setAllTracks(await scanMusic());
    } catch (e) {
      setScanError(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
      setScannedOnce(true);
    }
  }, []);

  useEffect(() => {
    const loadHidden = () =>
      getHiddenTrackIds()
        .then(setHiddenIds)
        .catch((e) => {
          console.warn('Failed to load hidden songs', e);
          setHiddenIds((ids) => ids ?? []);
        });
    rescan();
    loadHidden();
    // A scan may rename hidden songs to their stable keys.
    return onTrackIdsMigrated(loadHidden);
  }, [rescan]);

  // Songs added, retagged or removed while the app is open (for example by
  // Syncthing) show up by themselves, without the loading indicator.
  useEffect(() => {
    let running = false;
    let again = false;
    const update = async () => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          const found = await scanMusic();
          forgetArtwork();
          setAllTracks((old) => (JSON.stringify(old) === JSON.stringify(found) ? old : found));
        } while (again);
      } catch (e) {
        console.warn('Automatic rescan failed', e);
      } finally {
        running = false;
      }
    };
    const sub = MusicScanner?.addListener('onLibraryChanged', update);
    return () => sub?.remove();
  }, []);

  const hiddenSet = useMemo(() => new Set(hiddenIds ?? []), [hiddenIds]);
  const tracks = useMemo(() => allTracks.filter((t) => !hiddenSet.has(t.id)), [allTracks, hiddenSet]);
  const hiddenTracks = useMemo(() => {
    const byId = new Map(allTracks.map((t) => [t.id, t]));
    return (hiddenIds ?? []).map((id) => byId.get(id)).filter((t): t is Track => t != null);
  }, [allTracks, hiddenIds]);

  const hideTrack = useCallback(async (trackId: string) => {
    await setTrackHidden(trackId, true);
    setHiddenIds((ids) => [trackId, ...(ids ?? []).filter((id) => id !== trackId)]);
  }, []);

  const unhideTrack = useCallback(async (trackId: string) => {
    await setTrackHidden(trackId, false);
    setHiddenIds((ids) => (ids ?? []).filter((id) => id !== trackId));
  }, []);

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

  // ---- Sound effects ----
  const [effects, setEffectsState] = useState<Effects>(NO_EFFECTS);
  const effectsRef = useRef(effects);
  const speedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpeedChange = useRef(0);
  const effectsSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
  /** The source list in its original (unshuffled) order, its key and label. */
  const contextRef = useRef<{ key: string; tracks: Track[] } | null>(null);
  const queueLabelRef = useRef<string | null>(null);
  /** ID of the playlist that currently owns the lock screen / notification. */
  const lockOwnerRef = useRef<string | null>(null);
  /**
   * Position of a restored queue until you interact with it. The player reports
   * 0 until it has loaded, and saving that would lose your place.
   */
  const restoredSecondsRef = useRef<number | null>(null);
  playlistRef.current = playlist;
  queueRef.current = queue;
  currentIndexRef.current = currentIndex;
  queueLabelRef.current = queueLabel;

  // Release the native player when the app closes.
  useEffect(() => () => playlistRef.current.release(), []);

  /** Speed belongs to one native playlist, so it's set again on each new one. */
  const applySpeed = useCallback((p: AudioPlaylist) => {
    const e = effectsRef.current;
    AudioEffects?.setSpeedAsync(p, e.speed, pitchOf(e)).catch((err) => console.warn('Failed to set speed', err));
  }, []);

  const setEffects = useCallback(
    (e: Effects) => {
      effectsRef.current = e;
      setEffectsState(e);
      AudioEffects?.setAmounts(e.reverb, e.bass);
      // While dragging, change the speed a few times per second at most: each
      // change makes the player finish the sound it already prepared. The
      // timer makes sure the last position always gets applied.
      if (speedTimer.current) clearTimeout(speedTimer.current);
      const now = Date.now();
      if (now - lastSpeedChange.current >= SPEED_INTERVAL_MS) {
        lastSpeedChange.current = now;
        applySpeed(playlistRef.current);
      } else {
        speedTimer.current = setTimeout(() => {
          lastSpeedChange.current = Date.now();
          applySpeed(playlistRef.current);
        }, SPEED_INTERVAL_MS);
      }
      if (effectsSaveTimer.current) clearTimeout(effectsSaveTimer.current);
      effectsSaveTimer.current = setTimeout(() => {
        setSetting(EFFECTS_KEY, JSON.stringify(effectsRef.current)).catch(() => {});
      }, 500);
    },
    [applySpeed],
  );

  // Bring back the effects from last time.
  useEffect(() => {
    if (!AudioEffects) return;
    getSetting(EFFECTS_KEY)
      .then((raw) => {
        if (raw && effectsRef.current === NO_EFFECTS) setEffects(parseEffects(raw));
      })
      .catch((e) => console.warn('Failed to load effects', e));
  }, [setEffects]);

  const [equalizer, setEqualizerState] = useState<Equalizer>(FLAT_EQ);
  const equalizerSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setEqualizer = useCallback((eq: Equalizer) => {
    setEqualizerState(eq);
    AudioEffects?.setEqualizer(eq);
    if (equalizerSaveTimer.current) clearTimeout(equalizerSaveTimer.current);
    equalizerSaveTimer.current = setTimeout(() => {
      setSetting(EQUALIZER_KEY, JSON.stringify(eq)).catch(() => {});
    }, 500);
  }, []);

  const [evenVolume, setEvenVolumeState] = useState(false);
  const setEvenVolume = useCallback((on: boolean) => {
    setEvenVolumeState(on);
    AudioEffects?.setEvenVolume(on);
    setSetting(EVEN_VOLUME_KEY, on ? '1' : '0').catch(() => {});
  }, []);

  useEffect(() => {
    if (!AudioEffects) return;
    Promise.all([getSetting(EQUALIZER_KEY), getSetting(EVEN_VOLUME_KEY)])
      .then(([eq, even]) => {
        if (eq) setEqualizer(parseEq(eq));
        if (even === '1') setEvenVolume(true);
      })
      .catch((e) => console.warn('Failed to load the equalizer', e));
  }, [setEqualizer, setEvenVolume]);

  /** Replace the native playlist with `order`, starting at `index`. */
  const loadQueue = useCallback(
    (
      order: Track[],
      index: number,
      options: { seconds?: number; autoplay?: boolean; activateLockScreen?: boolean } = {},
    ) => {
      const old = playlistRef.current;
      old.pause();
      const isRestore = options.autoplay === false && options.activateLockScreen === false;
      restoredSecondsRef.current = isRestore ? options.seconds ?? 0 : null;

      const next = createAudioPlaylist({
        sources: order.map((t) => t.uri),
        loop: LOOP_FOR[repeatRef.current],
      });
      applySpeed(next);
      AudioEffects?.setSleepTargetAsync(next).catch(() => {});
      if (index > 0) next.skipTo(index);
      if (options.seconds) next.seekTo(options.seconds).catch(() => {});
      if (options.autoplay !== false) next.play();

      // Hand the lock screen / notification over to the new playlist. The order
      // matters: the old one must let go first, because clearing tears down
      // whichever playlist the service currently shows. On Android this also
      // keeps the foreground service running, which background playback needs.
      old.clearLockScreenControls();
      lockOwnerRef.current = null;
      if (options.activateLockScreen !== false) {
        next.setActiveForLockScreen(true, metadataFor(order[index]), LOCK_SCREEN_OPTIONS);
        lockOwnerRef.current = next.id;
      }
      old.destroy();
      // Free the old native player once the UI has switched to the new one.
      setTimeout(() => old.release(), 1000);

      playlistRef.current = next;
      queueRef.current = order;
      currentIndexRef.current = index;
      setPlaylist(next);
      setQueue(order);
      setCurrentIndex(index);
      if (lockOwnerRef.current === next.id) {
        showArtworkOnLockScreen(next, order[index], () => queueRef.current[currentIndexRef.current ?? -1]);
      }
    },
    [applySpeed],
  );

  /** Bring the queue up to date with the library, without interrupting the music. */
  const libraryRef = useRef<Map<string, Track> | null>(null);
  const updateQueue = useCallback(() => {
    const library = libraryRef.current;
    const index = currentIndexRef.current;
    if (!library || index == null) return;
    const { queue: updated, edits } = refreshQueue(queueRef.current, index, library);
    const p = playlistRef.current;
    for (const edit of edits) {
      if (edit.type === 'replace') {
        p.insert(library.get(queueRef.current[edit.index].id)!.uri, edit.index);
        p.remove(edit.index + 1);
      } else {
        p.remove(edit.index);
      }
    }
    const context = contextRef.current;
    if (context) {
      const songs = context.tracks.map((t) => library.get(t.id)).filter((t): t is Track => t != null);
      contextRef.current = { ...context, tracks: songs };
    }
    const changed = updated.length !== queueRef.current.length || updated.some((t, i) => t !== queueRef.current[i]);
    if (!changed) return;
    queueRef.current = updated;
    setQueue(updated);
  }, []);
  const updateQueueRef = useRef(updateQueue);
  updateQueueRef.current = updateQueue;

  useEffect(() => {
    if (!scannedOnce) return;
    libraryRef.current = new Map(allTracks.map((t) => [t.id, t]));
    updateQueue();
  }, [allTracks, scannedOnce, updateQueue]);

  /**
   * Make sure the current playlist owns the notification before playing. A
   * restored (not yet played) queue doesn't, so it doesn't show a notification
   * until you press play.
   */
  const ensureLockScreen = useCallback(() => {
    restoredSecondsRef.current = null;
    const p = playlistRef.current;
    if (lockOwnerRef.current === p.id) return;
    const track = queueRef.current[currentIndexRef.current ?? -1];
    if (!track) return;
    p.setActiveForLockScreen(true, metadataFor(track), LOCK_SCREEN_OPTIONS);
    lockOwnerRef.current = p.id;
    showArtworkOnLockScreen(p, track, () => queueRef.current[currentIndexRef.current ?? -1]);
  }, []);

  // Follow song changes made outside our buttons (song ended, lock screen,
  // headphones) and update the lock screen info.
  useEffect(() => {
    const sub = playlist.addListener('trackChanged', ({ currentIndex: index }) => {
      currentIndexRef.current = index;
      setCurrentIndex(index);
      updateQueueRef.current(); // the previous song may have been waiting for this
      const track = queueRef.current[index];
      saveResumeRef.current();
      if (track && lockOwnerRef.current === playlist.id) {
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
          ensureLockScreen();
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
    [loadQueue, ensureLockScreen],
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
    if (p.playing) {
      p.pause();
      saveResumeRef.current();
    } else {
      ensureLockScreen();
      p.play();
    }
  }, [ensureLockScreen]);

  const next = useCallback(() => {
    restoredSecondsRef.current = null;
    playlistRef.current.next();
  }, []);

  const previous = useCallback(() => {
    restoredSecondsRef.current = null;
    const p = playlistRef.current;
    if (p.currentTime > 3) p.seekTo(0).catch(() => {});
    else p.previous();
  }, []);

  const previousTrack = useCallback(() => {
    restoredSecondsRef.current = null;
    playlistRef.current.previous();
  }, []);

  const seekTo = useCallback((seconds: number) => {
    restoredSecondsRef.current = null;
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
    const position = { seconds: restoredSecondsRef.current ?? p.currentTime, autoplay: p.playing };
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

  // ---- Sleep timer ----
  const [sleepTimer, setSleepTimerState] = useState<SleepTimer | null>(null);

  const setSleepTimer = useCallback((after: number | 'endOfSong' | null) => {
    const ms = after === null ? null : after === 'endOfSong' ? -1 : after * 60_000;
    AudioEffects?.setSleepTimerAsync(ms)
      .then(() => setSleepTimerState(ms === null ? null : ms < 0 ? 'endOfSong' : { endsAt: Date.now() + ms }))
      .catch((e) => console.warn('Failed to set the sleep timer', e));
  }, []);

  useEffect(() => {
    const sub = AudioEffects?.addListener('onSleepTimerFinished', () => {
      setSleepTimerState(null);
      saveResumeRef.current();
    });
    return () => {
      sub?.remove();
      AudioEffects?.setSleepTimerAsync(null).catch(() => {});
    };
  }, []);

  // ---- Resume where you left off ----
  // The queue, current song and position are saved to the database while you
  // listen, and restored (paused) the next time the app starts.
  const restoredRef = useRef(false);

  const saveResume = useCallback(() => {
    if (!restoredRef.current) return; // don't overwrite the saved state before restoring it
    const index = currentIndexRef.current;
    const order = queueRef.current;
    if (index == null || order.length === 0) return;
    const state: ResumeState = {
      queueIds: order.map((t) => t.id),
      index,
      seconds: restoredSecondsRef.current ?? (playlistRef.current.currentTime || 0),
      label: queueLabelRef.current,
      contextKey: contextRef.current?.key ?? null,
      contextIds: contextRef.current?.tracks.map((t) => t.id) ?? null,
    };
    setSetting(RESUME_KEY, JSON.stringify(state)).catch(() => {});
  }, []);
  const saveResumeRef = useRef(saveResume);
  saveResumeRef.current = saveResume;

  // Restore once, after the first scan and the hidden-songs list have loaded.
  useEffect(() => {
    if (restoredRef.current || !scannedOnce || hiddenIds == null) return;
    restoredRef.current = true;
    (async () => {
      try {
        const raw = await getSetting(RESUME_KEY);
        if (!raw || queueRef.current.length > 0) return; // nothing saved, or already playing
        const saved = JSON.parse(raw) as ResumeState;
        const byId = new Map(tracks.map((t) => [t.id, t]));
        const pick = (ids: string[]) => ids.map((id) => byId.get(id)).filter((t): t is Track => t != null);

        const order = pick(saved.queueIds);
        if (order.length === 0) return;
        const savedCurrentId = saved.queueIds[saved.index];
        const found = order.findIndex((t) => t.id === savedCurrentId);
        // If the song was deleted or hidden, start the queue from the top.
        const index = found >= 0 ? found : 0;
        const seconds = found >= 0 ? saved.seconds : 0;

        if (saved.contextKey && saved.contextIds) {
          contextRef.current = { key: saved.contextKey, tracks: pick(saved.contextIds) };
        }
        setQueueLabel(saved.label);
        loadQueue(order, index, { seconds, autoplay: false, activateLockScreen: false });
      } catch (e) {
        console.warn('Failed to restore last session', e);
      }
    })();
  }, [scannedOnce, hiddenIds, tracks, loadQueue]);

  // Save the position every few seconds while playing, and when the app goes
  // to the background (Android may close it later without warning).
  useEffect(() => {
    const interval = setInterval(() => {
      if (playlistRef.current.playing) saveResumeRef.current();
    }, 5000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') saveResumeRef.current();
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, []);

  // Save right away when a new queue starts or the order changes.
  useEffect(() => {
    saveResumeRef.current();
  }, [queue]);

  const currentTrack = currentIndex != null ? queue[currentIndex] ?? null : null;

  const value = useMemo<PlayerContextValue>(
    () => ({
      tracks,
      hiddenTracks,
      hideTrack,
      unhideTrack,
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
      previousTrack,
      seekTo,
      toggleShuffle,
      cycleRepeat,
      sleepTimer,
      setSleepTimer,
    }),
    [
      tracks, hiddenTracks, hideTrack, unhideTrack, scanning, scanError, rescan, playlist, queue, currentTrack, queueLabel, shuffle, repeat,
      playFrom, shufflePlay, togglePlay, next, previous, previousTrack, seekTo, toggleShuffle, cycleRepeat, sleepTimer, setSleepTimer,
    ],
  );

  const effectsValue = useMemo(
    () => ({ effects, setEffects, equalizer, setEqualizer, evenVolume, setEvenVolume }),
    [effects, setEffects, equalizer, setEqualizer, evenVolume, setEvenVolume],
  );

  return (
    <PlayerContext.Provider value={value}>
      <EffectsContext.Provider value={effectsValue}>{children}</EffectsContext.Provider>
    </PlayerContext.Provider>
  );
}

export function useEffects(): EffectsContextValue {
  const value = useContext(EffectsContext);
  if (!value) throw new Error('useEffects must be used inside <PlayerProvider>');
  return value;
}

export function usePlayer(): PlayerContextValue {
  const value = useContext(PlayerContext);
  if (!value) throw new Error('usePlayer must be used inside <PlayerProvider>');
  return value;
}

const RESUME_KEY = 'resume';
const EFFECTS_KEY = 'effects';
const EQUALIZER_KEY = 'equalizer';
const EVEN_VOLUME_KEY = 'evenVolume';
const SPEED_INTERVAL_MS = 120;

type ResumeState = {
  queueIds: string[];
  index: number;
  seconds: number;
  label: string | null;
  contextKey: string | null;
  contextIds: string[] | null;
};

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
