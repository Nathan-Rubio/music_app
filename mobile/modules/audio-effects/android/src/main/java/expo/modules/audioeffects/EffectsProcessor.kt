package expo.modules.audioeffects

import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.audio.AudioProcessor.AudioFormat
import androidx.media3.common.audio.AudioProcessor.StreamMetadata
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.common.util.UnstableApi
import expo.modules.audio.PlaylistAudioProcessors
import java.nio.ByteBuffer

/** The amounts shared by every player, so a new queue starts with the same sound. */
object EffectsSettings {
  @Volatile var reverb = 0f
  @Volatile var bass = 0f
  /** Decibels per band, see [EffectsEngine.setBands]. Replace the array, don't change it. */
  @Volatile var bands = FloatArray(EffectsEngine.BANDS)
  @Volatile var evenVolume = false
}

/** Runs [EffectsEngine] on the decoded audio, just before the speed and pitch change. */
@UnstableApi
class EffectsProcessor : BaseAudioProcessor(), PlaylistAudioProcessors.SongListener {
  private var engine: EffectsEngine? = null
  private var engineFormat = AudioFormat.NOT_SET
  private var samples = ShortArray(0)
  private var songGain = 1f

  override fun onConfigure(inputAudioFormat: AudioFormat): AudioFormat {
    val supported = inputAudioFormat.encoding == C.ENCODING_PCM_16BIT && inputAudioFormat.channelCount in 1..2
    // Anything else (e.g. surround) plays without effects.
    return if (supported) inputAudioFormat else AudioFormat.NOT_SET
  }

  /** The next audio belongs to this song. */
  override fun onSong(format: Format) {
    songGain = evenVolumeGain(format)
    engine?.setGain(gain(), true)
  }

  private fun gain() = if (EffectsSettings.evenVolume) songGain else 1f

  private fun EffectsEngine.update() {
    setAmounts(EffectsSettings.reverb, EffectsSettings.bass)
    setBands(EffectsSettings.bands)
    setGain(gain(), false)
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    val bytes = inputBuffer.remaining()
    if (bytes == 0) return
    val output = replaceOutputBuffer(bytes)
    val engine = engine
    engine?.update()
    if (engine == null || engine.isBypassed) {
      engine?.process(samples, 0) // clears any leftover echo
      output.put(inputBuffer)
    } else {
      val count = bytes / 2
      if (samples.size < count) samples = ShortArray(count)
      inputBuffer.asShortBuffer().get(samples, 0, count)
      inputBuffer.position(inputBuffer.limit())
      engine.process(samples, count)
      output.asShortBuffer().put(samples, 0, count)
      output.position(bytes)
    }
    output.flip()
  }

  /**
   * Called when playback starts, after seeking, and on every speed change. The
   * echo is kept, so it doesn't cut out while the speed is being dragged.
   */
  override fun onFlush(streamMetadata: StreamMetadata) {
    if (inputAudioFormat == AudioFormat.NOT_SET) return
    if (engine != null && engineFormat == inputAudioFormat) return
    engineFormat = inputAudioFormat
    engine = EffectsEngine(inputAudioFormat.sampleRate, inputAudioFormat.channelCount).apply {
      update()
      reset()
    }
  }

  override fun onReset() {
    engine = null
    engineFormat = AudioFormat.NOT_SET
    samples = ShortArray(0)
  }
}
