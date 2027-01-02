# Offline Music – Desktop (Windows)

Desktop companion for the Offline Music phone app: manage your music folder, fix song
info (artist, album, cover, lyrics) and, later, sync songs and playlists to the phone.

Built with Electron, React and TypeScript.

## Run it (Windows)

Requires [Node.js](https://nodejs.org) 22 or newer.

```bash
cd desktop
npm install
npm run dev
```

`npm run dev` opens the app and reloads it automatically when the code changes.

The dev server uses port **5197** (not Vite's usual 5173), so it can run alongside other
projects. To pick another port for one run:

```bash
# Command Prompt
set DESKTOP_DEV_PORT=6000 && npm run dev
# PowerShell
$env:DESKTOP_DEV_PORT=6000; npm run dev
```

## What it does so far

**Library**: choose your music folder (folders inside it are included), then the app lists every
song with its cover, title, artist, album, track, year and length, read from the file's tags.

Songs that need fixing get a badge, and the filters at the top show only those:

| Badge | Meaning |
| --- | --- |
| No title / No artist / No album | The tag is missing, so the phone shows the file name or "Unknown". |
| Title looks wrong | The title still has video leftovers like "(Official Video)" or a YouTube id, or the whole "Artist - Title" file name. |
| No cover | No cover image inside the file. |
| Duplicate | Another file has exactly the same audio (tags and covers are ignored), so the phone lists the song twice. Point at the badge to see which file. |
| Can't read | The file is damaged or isn't really an audio file. |

Search by title, artist, album or file name, and sort by file, title, artist or album.
**Rescan** after changing files outside the app.

**Player**: click ▶ on a song's cover to play it. The player at the bottom has previous, next, seeking and
volume, and continues with the songs as they were listed when you pressed play. The keyboard's media keys work too.

**Song editor**: click a song to edit its title, artist, album, album artist, track, disc, year,
genre, lyrics and the compilation flag.

- **Cover**: drop an image on the cover box, paste one with Ctrl+V, or choose a file. Any image
  (JPEG, PNG, WebP…) is saved as a JPEG of at most 800×800 px.
- **Fill title and artist from the file name** turns e.g. `01 Avicii - Wake Me Up (Official Video).mp3`
  into artist "Avicii" and title "Wake Me Up".
- **Saving** writes standard ID3v2.4 tags (what Android and Windows read best) and changes only the
  fields you edited; other tags, such as Picard's MusicBrainz ids, stay as they are. The cover is
  stored in the form Windows Explorer needs to show thumbnails. Leaving "Part of a compilation"
  unticked removes the flag, so the phone doesn't group the song under "Various Artists".
- **Backups**: the first time a song is changed, the original file is copied to
  `%APPDATA%\offline-music-desktop\backups` (same folders as your music folder). **Restore original**
  puts it back. Backups are never deleted by the app.

**Identify**: the **Identify…** button above the list recognises songs by their sound and suggests
their title, artist, original album, track number, year and cover.

1. Each song's audio fingerprint is made with `fpcalc` (Chromaprint).
2. [AcoustID](https://acoustid.org) finds the recording with that fingerprint.
3. [MusicBrainz](https://musicbrainz.org) lists the albums the recording is on. The app picks the original
   studio album, then an EP, then a single, before compilations, soundtracks and live albums.
4. The front cover comes from the [Cover Art Archive](https://coverartarchive.org).

Nothing is written until you tick suggestions and click **Apply**. Suggestions marked ⚠ (a weak sound
match, or a file much longer or shorter than the release) start unticked. Applying works like Save in
the editor (backup first) and also writes the MusicBrainz ids, so Picard recognises the song later.
Songs that aren't identified can be edited by hand. It takes about 2 seconds a song, because
MusicBrainz allows one request per second.

**Ask Claude**: for songs Identify can't recognise, **Ask Claude about these songs** copies a message
listing them (file, length, current tags) with instructions to look them up and answer in a fixed JSON
format. Paste it into a chat in the Claude app, then copy Claude's whole reply and paste it back into
the panel. Its answers appear in the same review list, marked "Claude"; ones Claude isn't sure about
start unticked. This uses your Claude plan, no API key or extra cost.

- Only title, artist, album, album artist, track, disc and year are taken from the reply. MusicBrainz
  ids from a chat aren't written into files.
- If Claude names a MusicBrainz release, its cover is fetched from the Cover Art Archive (or another
  edition of the same album), so you see it before applying.
- Entries whose number and file name don't match a song in the message are skipped and listed.

Identify needs two things:

- **An AcoustID key** (free): register the app at <https://acoustid.org/new-application> and paste the
  "API key" into the Identify panel. It's stored in `%APPDATA%\offline-music-desktop\settings.json`.
- **fpcalc.exe**: if [MusicBrainz Picard](https://picard.musicbrainz.org) is installed, the app uses
  the copy that comes with it. Otherwise download `chromaprint-fpcalc-…-windows-x86_64.zip` from
  <https://acoustid.org/chromaprint> and put `fpcalc.exe` in `desktop\resources\`.

**Even volume**: the **Even volume…** button measures how loud each song is (ITU-R BS.1770, the method
streaming services use) and saves the result as the standard ReplayGain 2 tags, `REPLAYGAIN_TRACK_GAIN` and
`REPLAYGAIN_TRACK_PEAK`. The phone app's **Even volume** (Effects → Equalizer, from version 1.2.0) reads them.

- The sound in the files isn't changed, and neither are the other tags. Originals are backed up first, as above.
- Only songs without these tags are measured, so after adding music just open it again. MP3 only.
- **Restore original** in the editor also takes the tags away if the backup is from before measuring.

**Lyrics**: the **Lyrics…** button looks up songs without lyrics on [LRCLIB](https://lrclib.net), a free
community service that needs no key, and saves the lyrics inside the files. The phone app shows them offline.

- Only the title and artist are sent, so those need to be right first. MP3 only.
- Lyrics timed line by line are used when title, artist and length all match. Otherwise the plain text is saved,
  since the times of another version would drift.
- They're stored in the standard lyrics tag (ID3 `USLT`), timed ones as LRC text: `[00:12.34]line`.
- For songs that aren't found, paste the lyrics in the song editor, as plain or LRC text.
- **Restore original** also takes the lyrics away if the backup is from before they were added.

Files are never renamed or moved.

## How it's organized

| Folder | What runs there |
| --- | --- |
| `src/main/` | **Main process** (Node.js): creates the window, reads files, edits tags. `library.ts` scans the folder and reads tags with [music-metadata](https://github.com/Borewit/music-metadata); `editor.ts` writes tags with the same library and keeps the backups. `identify.ts` runs fpcalc and asks AcoustID, MusicBrainz and the Cover Art Archive. `loudness.ts` measures loudness, decoding with [mpg123-decoder](https://github.com/eshaz/wasm-audio-decoders), in background threads started by `loudnessPool.ts`. `lyrics.ts` looks up lyrics, and `audio.ts` gives the player its sound. |
| `src/preload/` | **Bridge**: exposes a small set of safe functions to the UI as `window.api`. |
| `src/renderer/` | **UI** (React): what you see. It can't touch files directly; it asks the main process through `window.api`. |
| `src/shared/` | Types shared by both sides, e.g. the list of `window.api` functions. |

## Troubleshooting

**`Error: Electron uninstall`**: the Electron program itself (about 100 MB) wasn't downloaded. `npm install` does this automatically now; to do it by hand, run this in the `desktop` folder:

```
npx install-electron
```

## Settings

The app remembers your music folder in `%APPDATA%\offline-music-desktop\settings.json`. Delete that file to start fresh.
