import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import { setAudioModeAsync, useAudioPlaylist, type AudioPlaylist } from 'expo-audio';
import type { Track } from './library';

const LOCK_SCREEN_OPTIONS = {
  showNextTrack: true,
  showPreviousTrack: true,
  showSeekForward: false,
  showSeekBackward: false,
};

/**
 * Owns the one native playlist for the whole library.
 *
 * The playlist lives in native code (Android's ExoPlayer inside a foreground
 * service), so it keeps playing and moving to the next song even when the app
 * is in the background or the screen is off.
 */
export function usePlayer(tracks: Track[]) {
  // Configure the audio session once: keep playing in the background, and take
  // exclusive audio focus (other apps pause; we pause for phone calls).
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch((e) => console.warn('Failed to set audio mode', e));
  }, []);

  const sources = useMemo(() => tracks.map((t) => t.uri), [tracks]);

  // Rebuilt only when `sources` changes (i.e. after a rescan finds different songs).
  const playlist = useAudioPlaylist({ sources, loop: 'all' });

  // Tracks which playlist instance currently owns the lock-screen controls.
  const lockScreenOwner = useRef<string | null>(null);

  // When the song changes (from our UI, the lock screen, or auto-advance),
  // update the title shown in the notification / lock screen.
  useEffect(() => {
    const sub = playlist.addListener('trackChanged', ({ currentIndex }) => {
      const track = tracks[currentIndex];
      if (track && lockScreenOwner.current === playlist.id) {
        playlist.updateLockScreenMetadata(metadataFor(track));
      }
    });
    return () => sub.remove();
  }, [playlist, tracks]);

  const playTrack = useCallback(
    (index: number) => {
      const track = tracks[index];
      if (!track) return;
      playlist.skipTo(index);
      playlist.play();
      activateLockScreen(playlist, track, lockScreenOwner);
    },
    [playlist, tracks],
  );

  return { playlist, playTrack };
}

function activateLockScreen(
  playlist: AudioPlaylist,
  track: Track,
  owner: RefObject<string | null>,
) {
  if (owner.current === playlist.id) {
    playlist.updateLockScreenMetadata(metadataFor(track));
    return;
  }
  // On Android this also starts the foreground service. Without it, the OS
  // stops background audio after a few minutes.
  playlist.setActiveForLockScreen(true, metadataFor(track), LOCK_SCREEN_OPTIONS);
  owner.current = playlist.id;
}

function metadataFor(track: Track) {
  return { title: track.title, artist: 'Offline Music' };
}
