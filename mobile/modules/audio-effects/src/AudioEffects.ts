import { requireOptionalNativeModule } from 'expo';
import type { AudioPlaylist } from 'expo-audio';

type AudioEffectsModule = {
  /** Reverb and bass boost, both 0 to 1. Kept for playlists created later. */
  setAmounts(reverb: number, bass: number): void;
  /** Speed and pitch multipliers, 1 = normal. New playlists start at normal speed. */
  setSpeedAsync(playlist: AudioPlaylist, speed: number, pitch: number): Promise<void>;
};

/** The native module, or null on app builds that don't include it. */
export const AudioEffects = requireOptionalNativeModule<AudioEffectsModule>('AudioEffects');
