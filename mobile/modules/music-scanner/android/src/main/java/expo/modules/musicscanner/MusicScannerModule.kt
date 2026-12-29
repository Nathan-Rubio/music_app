package expo.modules.musicscanner

import android.content.ContentResolver
import android.content.ContentUris
import android.content.Context
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Log
import android.util.Size
import androidx.annotation.RequiresApi
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Reads song information that Android's media index (MediaStore) already has:
 * title, artist and album from the files' tags, plus cover art.
 */
class MusicScannerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val handler = Handler(Looper.getMainLooper())
  private val notifyChanged = Runnable { sendEvent("onLibraryChanged", emptyMap()) }

  /** Android reports every file on its own, so wait until a sync has gone quiet. */
  private val observer = object : ContentObserver(handler) {
    override fun onChange(selfChange: Boolean) {
      handler.removeCallbacks(notifyChanged)
      handler.postDelayed(notifyChanged, 2000)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("MusicScanner")

    Events("onLibraryChanged")

    OnStartObserving("onLibraryChanged") {
      context.contentResolver.registerContentObserver(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, true, observer)
    }

    OnStopObserving("onLibraryChanged") {
      handler.removeCallbacks(notifyChanged)
      appContext.reactContext?.contentResolver?.unregisterContentObserver(observer)
    }

    /** Every audio file on the device, with its tag information. */
    AsyncFunction("getTracksAsync") Coroutine { ->
      withContext(Dispatchers.IO) {
        readNewFiles()
        queryTracks()
      }
    }

    /**
     * Saves the cover art of a song as a JPEG in the app's cache and returns its
     * file:// URI, or null if the song has no cover. Cached after the first call.
     */
    AsyncFunction("getArtworkAsync") Coroutine { uri: String, size: Int ->
      withContext(Dispatchers.IO) { loadArtwork(Uri.parse(uri), size) }
    }
  }

  /** Files Android couldn't read, with their size, so they aren't tried again on every scan. */
  private val unreadable = mutableSetOf<Pair<String, Long>>()

  /**
   * Files copied by another app (such as Syncthing) can stay "pending" in Android's
   * index: no title or length yet, and hidden from normal queries. Ask Android to
   * read them now, and wait for it.
   */
  @Synchronized
  private fun readNewFiles() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    try {
      val paths = unreadFiles().filter { it !in unreadable }.map { it.first }
      if (paths.isEmpty()) return
      val done = CountDownLatch(paths.size)
      MediaScannerConnection.scanFile(context, paths.toTypedArray(), null) { _, _ -> done.countDown() }
      // If this takes too long, the files show up in the next scan instead.
      if (done.await(20, TimeUnit.SECONDS)) unreadable.addAll(unreadFiles().filter { it.first in paths })
    } catch (e: Exception) {
      Log.w("MusicScanner", "Couldn't read new files", e)
    }
  }

  /** Path and size of the audio files Android hasn't read yet. */
  @RequiresApi(Build.VERSION_CODES.R)
  private fun unreadFiles(): List<Pair<String, Long>> {
    val args = Bundle().apply {
      putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_INCLUDE)
      putString(ContentResolver.QUERY_ARG_SQL_SELECTION, "${MediaStore.Audio.Media.DURATION} IS NULL")
    }
    val files = mutableListOf<Pair<String, Long>>()
    context.contentResolver.query(
      MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL),
      arrayOf(MediaStore.Audio.Media.DATA), args, null
    )?.use { c ->
      while (c.moveToNext()) c.getStringOrNull(0)?.let { files.add(it to File(it).length()) }
    }
    return files
  }

  private fun queryTracks(): List<Map<String, Any?>> {
    val collection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
    } else {
      MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
    }
    val projection = arrayOf(
      MediaStore.Audio.Media._ID,
      MediaStore.Audio.Media.DISPLAY_NAME,
      MediaStore.Audio.Media.TITLE,
      MediaStore.Audio.Media.ARTIST,
      MediaStore.Audio.Media.ALBUM,
      MediaStore.Audio.Media.ALBUM_ID,
      MediaStore.Audio.Media.TRACK,
      MediaStore.Audio.Media.DURATION,
      MediaStore.Audio.Media.DATE_ADDED,
    )
    val tracks = mutableListOf<Map<String, Any?>>()
    context.contentResolver.query(collection, projection, null, null, null)?.use { c ->
      val id = c.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
      val filename = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
      val title = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
      val artist = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
      val album = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
      val albumId = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
      val track = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK)
      val duration = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
      val dateAdded = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED)
      while (c.moveToNext()) {
        val rowId = c.getLong(id)
        tracks.add(
          mapOf(
            "uri" to ContentUris.withAppendedId(collection, rowId).toString(),
            "filename" to c.getStringOrNull(filename),
            "title" to c.getStringOrNull(title),
            "artist" to c.getStringOrNull(artist)?.takeUnless { it == MediaStore.UNKNOWN_STRING },
            "album" to c.getStringOrNull(album),
            "albumId" to c.getLongOrNull(albumId)?.toString(),
            "trackNumber" to c.getLongOrNull(track),
            "durationMs" to c.getLongOrNull(duration)?.takeIf { it > 0 },
            "dateAdded" to c.getLongOrNull(dateAdded),
          )
        )
      }
    }
    return tracks
  }

  private fun loadArtwork(uri: Uri, size: Int): String? {
    val dir = File(context.cacheDir, "artwork").apply { mkdirs() }
    // Includes the modified time, so a changed cover isn't hidden by the saved one.
    val file = File(dir, "${uri.lastPathSegment}_${modifiedAt(uri)}_$size.jpg")
    if (file.exists()) return Uri.fromFile(file).toString()

    val bitmap = loadThumbnail(uri, size) ?: loadEmbeddedPicture(uri, size) ?: return null
    FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
    bitmap.recycle()
    return Uri.fromFile(file).toString()
  }

  private fun modifiedAt(uri: Uri): Long = try {
    context.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.DATE_MODIFIED), null, null, null)
      ?.use { if (it.moveToFirst()) it.getLong(0) else 0 } ?: 0
  } catch (e: Exception) {
    0
  }

  private fun loadThumbnail(uri: Uri, size: Int): Bitmap? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return null
    return try {
      context.contentResolver.loadThumbnail(uri, Size(size, size), null)
    } catch (e: Exception) {
      null
    }
  }

  private fun loadEmbeddedPicture(uri: Uri, size: Int): Bitmap? {
    val retriever = MediaMetadataRetriever()
    return try {
      retriever.setDataSource(context, uri)
      val bytes = retriever.embeddedPicture ?: return null
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
      var sample = 1
      while (bounds.outWidth / (sample * 2) >= size && bounds.outHeight / (sample * 2) >= size) sample *= 2
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
    } catch (e: Exception) {
      null
    } finally {
      try { retriever.release() } catch (_: Exception) {}
    }
  }
}

private fun android.database.Cursor.getStringOrNull(index: Int): String? =
  if (isNull(index)) null else getString(index)

private fun android.database.Cursor.getLongOrNull(index: Int): Long? =
  if (isNull(index)) null else getLong(index)
