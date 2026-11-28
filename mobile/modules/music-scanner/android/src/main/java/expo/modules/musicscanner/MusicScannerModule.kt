package expo.modules.musicscanner

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream

/**
 * Reads song information that Android's media index (MediaStore) already has:
 * title, artist and album from the files' tags, plus cover art.
 */
class MusicScannerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("MusicScanner")

    /** Every audio file on the device, with its tag information. */
    AsyncFunction("getTracksAsync") Coroutine { ->
      withContext(Dispatchers.IO) { queryTracks() }
    }

    /**
     * Saves the cover art of a song as a JPEG in the app's cache and returns its
     * file:// URI, or null if the song has no cover. Cached after the first call.
     */
    AsyncFunction("getArtworkAsync") Coroutine { uri: String, size: Int ->
      withContext(Dispatchers.IO) { loadArtwork(Uri.parse(uri), size) }
    }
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
    val file = File(dir, "${uri.lastPathSegment}_$size.jpg")
    if (file.exists()) return Uri.fromFile(file).toString()

    val bitmap = loadThumbnail(uri, size) ?: loadEmbeddedPicture(uri, size) ?: return null
    FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
    bitmap.recycle()
    return Uri.fromFile(file).toString()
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
