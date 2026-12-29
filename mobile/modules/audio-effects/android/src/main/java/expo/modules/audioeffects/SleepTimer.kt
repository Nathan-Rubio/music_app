package expo.modules.audioeffects

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import java.lang.ref.WeakReference

/**
 * Pauses the music after a while, fading it out first, or at the end of the song.
 *
 * Runs natively so it doesn't depend on JavaScript timers, which Android may hold
 * back while the screen is off. All functions must be called on the main thread.
 */
@UnstableApi
class SleepTimer(private val onFinished: () -> Unit) {
  private val handler = Handler(Looper.getMainLooper())
  private var player = WeakReference<ExoPlayer>(null)
  private var endsAt: Long? = null
  private var atEndOfSong = false
  private var fadeMs = 0L
  private var fading = false

  private val tick = object : Runnable {
    override fun run() {
      val left = (endsAt ?: return) - SystemClock.elapsedRealtime()
      if (left <= 0) {
        player.get()?.pause()
        finish()
        return
      }
      if (left < fadeMs) {
        fading = true
        // Squared, because hearing is closer to that than to a straight line.
        val level = left.toFloat() / fadeMs
        player.get()?.volume = level * level
      }
      handler.postDelayed(this, if (left < fadeMs) 100 else minOf(1000, left - fadeMs + 1))
    }
  }

  private val listener = object : Player.Listener {
    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
      if (atEndOfSong && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) finish()
    }

    override fun onPlaybackStateChanged(playbackState: Int) {
      if (atEndOfSong && playbackState == Player.STATE_ENDED) finish()
    }
  }

  /** The player to pause. Call again when a new queue replaces it: the timer carries over. */
  fun attach(next: ExoPlayer) {
    val old = player.get()
    if (old === next) return
    old?.removeListener(listener)
    old?.pauseAtEndOfMediaItems = false
    player = WeakReference(next)
    next.addListener(listener)
    next.pauseAtEndOfMediaItems = atEndOfSong
  }

  fun startAfter(durationMs: Long) {
    cancel()
    endsAt = SystemClock.elapsedRealtime() + durationMs
    fadeMs = minOf(FADE_MS, durationMs / 2)
    handler.post(tick)
  }

  fun startAtEndOfSong() {
    cancel()
    atEndOfSong = true
    player.get()?.pauseAtEndOfMediaItems = true
  }

  fun cancel() {
    handler.removeCallbacks(tick)
    endsAt = null
    atEndOfSong = false
    player.get()?.let {
      it.pauseAtEndOfMediaItems = false
      if (fading) it.volume = 1f
    }
    fading = false
  }

  private fun finish() {
    cancel()
    onFinished()
  }

  private companion object {
    const val FADE_MS = 15_000L
  }
}
