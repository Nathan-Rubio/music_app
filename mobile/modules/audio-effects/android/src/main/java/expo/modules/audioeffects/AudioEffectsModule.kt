package expo.modules.audioeffects

import androidx.annotation.OptIn
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.util.UnstableApi
import expo.modules.audio.AudioPlaylist
import expo.modules.audio.PlaylistAudioProcessors
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Reverb, bass, equalizer, even volume, speed, pitch and the sleep timer for expo-audio playlists. */
@OptIn(UnstableApi::class)
class AudioEffectsModule : Module() {
  private val sleepTimer = SleepTimer { sendEvent("onSleepTimerFinished", emptyMap()) }

  override fun definition() = ModuleDefinition {
    Name("AudioEffects")

    Events("onSleepTimerFinished")

    // Runs before any JavaScript, so every playlist gets the processor.
    OnCreate {
      PlaylistAudioProcessors.factory = { arrayOf(EffectsProcessor()) }
    }

    /** Reverb and bass, 0 to 1. Applies to all playlists, now and later. */
    Function("setAmounts") { reverb: Float, bass: Float ->
      EffectsSettings.reverb = reverb.coerceIn(0f, 1f)
      EffectsSettings.bass = bass.coerceIn(0f, 1f)
    }

    /** Decibels per band, -12 to 12. Applies to all playlists, now and later. */
    Function("setEqualizer") { bands: List<Float> ->
      EffectsSettings.bands = bands.toFloatArray()
    }

    /** Play every song at a similar volume, using the loudness saved in its tags. */
    Function("setEvenVolume") { on: Boolean ->
      EffectsSettings.evenVolume = on
    }

    /** Speed and pitch multipliers (1 = normal) of one playlist. */
    AsyncFunction("setSpeedAsync") { playlist: AudioPlaylist, speed: Float, pitch: Float ->
      playlist.ref.playbackParameters = PlaybackParameters(speed.coerceIn(0.25f, 2f), pitch.coerceIn(0.25f, 2f))
    }.runOnQueue(Queues.MAIN)

    /** Which playlist the sleep timer pauses. */
    AsyncFunction("setSleepTargetAsync") { playlist: AudioPlaylist ->
      sleepTimer.attach(playlist.ref)
    }.runOnQueue(Queues.MAIN)

    /** Milliseconds until the music pauses, -1 for the end of the song, or null to turn it off. */
    AsyncFunction("setSleepTimerAsync") { durationMs: Double? ->
      when {
        durationMs == null -> sleepTimer.cancel()
        durationMs < 0 -> sleepTimer.startAtEndOfSong()
        else -> sleepTimer.startAfter(durationMs.toLong())
      }
    }.runOnQueue(Queues.MAIN)
  }
}
