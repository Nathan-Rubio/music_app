package expo.modules.audioeffects

import androidx.annotation.OptIn
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.util.UnstableApi
import expo.modules.audio.AudioPlaylist
import expo.modules.audio.PlaylistAudioProcessors
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Reverb, bass, speed and pitch for expo-audio playlists. */
@OptIn(UnstableApi::class)
class AudioEffectsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AudioEffects")

    // Runs before any JavaScript, so every playlist gets the processor.
    OnCreate {
      PlaylistAudioProcessors.factory = { arrayOf(EffectsProcessor()) }
    }

    /** Reverb and bass, 0 to 1. Applies to all playlists, now and later. */
    Function("setAmounts") { reverb: Float, bass: Float ->
      EffectsSettings.reverb = reverb.coerceIn(0f, 1f)
      EffectsSettings.bass = bass.coerceIn(0f, 1f)
    }

    /** Speed and pitch multipliers (1 = normal) of one playlist. */
    AsyncFunction("setSpeedAsync") { playlist: AudioPlaylist, speed: Float, pitch: Float ->
      playlist.ref.playbackParameters = PlaybackParameters(speed.coerceIn(0.25f, 2f), pitch.coerceIn(0.25f, 2f))
    }.runOnQueue(Queues.MAIN)
  }
}
