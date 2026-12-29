package expo.modules.audioeffects

import androidx.annotation.OptIn
import androidx.media3.common.Format
import androidx.media3.common.util.UnstableApi
import androidx.media3.extractor.metadata.id3.TextInformationFrame
import androidx.media3.extractor.metadata.vorbis.VorbisComment
import kotlin.math.min
import kotlin.math.pow

/**
 * Volume change that brings a song to the common level, from the standard
 * ReplayGain tags in the file. Songs without them are left as they are.
 */
@OptIn(UnstableApi::class)
internal fun evenVolumeGain(format: Format): Float {
  val metadata = format.metadata ?: return 1f
  var gainDb: Float? = null
  var peak: Float? = null
  for (i in 0 until metadata.length()) {
    val (key, value) = when (val entry = metadata.get(i)) {
      is TextInformationFrame -> entry.description to entry.values.firstOrNull()
      is VorbisComment -> entry.key to entry.value
      else -> continue
    }
    when (key?.uppercase()) {
      "REPLAYGAIN_TRACK_GAIN" -> gainDb = number(value)
      "REPLAYGAIN_TRACK_PEAK" -> peak = number(value)
    }
  }
  val gain = 10f.pow(((gainDb ?: return 1f) + ABOVE_REFERENCE_DB).coerceIn(-24f, 12f) / 20)
  // Don't push a quiet song past full scale; without a known peak, don't raise it at all.
  val loudest = peak?.takeIf { it > 0 }?.let { 1 / it } ?: 1f
  return if (gain > 1) min(gain, loudest.coerceAtLeast(1f)) else gain
}

/** "-7.23 dB" to -7.23 */
private fun number(text: String?): Float? =
  text?.trim()?.substringBefore(' ')?.toFloatOrNull()?.takeIf { it.isFinite() }

/** ReplayGain aims for -18 LUFS, which is quiet on a phone. This gives -14, like most streaming apps. */
private const val ABOVE_REFERENCE_DB = 4f
