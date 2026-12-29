import { requireOptionalNativeModule, type NativeModule } from 'expo';
import type { AudioPlaylist } from 'expo-audio';

type AudioEffectsEvents = { onSleepTimerFinished: () => void };

type AudioEffectsModule = InstanceType<typeof NativeModule<AudioEffectsEvents>> & {
  /** Reverb and bass boost, both 0 to 1. Kept for playlists created later. */
  setAmounts(reverb: number, bass: number): void;
  /** Decibels per band (see EQ_BANDS), -12 to 12. Kept for playlists created later. */
  setEqualizer(bands: number[]): void;
  /** Play every song at a similar volume, using the loudness saved in its tags. */
  setEvenVolume(on: boolean): void;
  /** Speed and pitch multipliers, 1 = normal. New playlists start at normal speed. */
  setSpeedAsync(playlist: AudioPlaylist, speed: number, pitch: number): Promise<void>;
  /** Which playlist the sleep timer pauses. Call for each new playlist. */
  setSleepTargetAsync(playlist: AudioPlaylist): Promise<void>;
  /** Milliseconds until the music fades out and pauses, -1 for the end of the song, null for off. */
  setSleepTimerAsync(durationMs: number | null): Promise<void>;
};

/** The native module, or null on app builds that don't include it. */
export const AudioEffects = requireOptionalNativeModule<AudioEffectsModule>('AudioEffects');
