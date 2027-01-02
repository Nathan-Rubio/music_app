import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import type { CoverEdit, SongEdit, SongInfo } from '../../../shared/api';

/** Covers are saved as JPEG at most this many pixels wide or tall: sharp on a phone, small in the file. */
const COVER_MAX_SIZE = 800;
const COVER_QUALITY = 0.9;

type Form = {
  title: string;
  artist: string;
  album: string;
  albumArtist: string;
  genre: string;
  trackNumber: string;
  trackTotal: string;
  discNumber: string;
  discTotal: string;
  year: string;
  compilation: boolean;
};

function formFrom(song: SongInfo): Form {
  const num = (n: number | null) => (n === null ? '' : String(n));
  return {
    title: song.title ?? '',
    artist: song.artist ?? '',
    album: song.album ?? '',
    albumArtist: song.albumArtist ?? '',
    genre: song.genre ?? '',
    trackNumber: num(song.trackNumber),
    trackTotal: num(song.trackTotal),
    discNumber: num(song.discNumber),
    discTotal: num(song.discTotal),
    year: num(song.year),
    compilation: song.compilation,
  };
}

/** A whole number from a field, null if empty. Throws a readable message if it isn't one. */
function parseNumber(value: string, label: string, min: number, max: number): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

// Leftovers of downloaded videos in a file name, e.g. "(Official Video)", "[4K]", "(Lyrics)", "(youtube)".
const NAME_JUNK =
  /\s*[([][^)\]]*\b(official|lyrics?|video|audio|visuali[sz]er|4k|hd|hq|youtube|soundtrack|remaster(ed)?)\b[^)\]]*[)\]]/gi;

/**
 * Guesses artist and title from a file name like "01 Avicii - Wake Me Up (Official Video).mp3":
 * drops the track number, the extension and video leftovers, then splits at " - ".
 */
export function guessFromFileName(fileName: string): { artist: string | null; title: string } {
  let stem = fileName.replace(/\.[^.]+$/, '');
  stem = stem.replace(/\[[A-Za-z0-9_-]{11}\]/g, ''); // YouTube id
  stem = stem.replace(NAME_JUNK, '');
  stem = stem.replace(/^\s*\d{1,3}(-\d{1,3})?[\s.]+(?=\S)/, ''); // "01 ", "1-01 ", "03. "
  stem = stem.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = stem.split(' - ').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return { artist: parts[0], title: parts.slice(1).join(' - ') };
  return { artist: null, title: stem };
}

/** Turns any image the browser can open (JPEG, PNG, WebP, GIF…) into a square-ish JPEG of at most 800 px. */
async function toCoverJpeg(blob: Blob): Promise<{ jpeg: Uint8Array; url: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, COVER_MAX_SIZE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#000'; // Transparent PNGs get a black background instead of turning black-and-garbled.
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const out = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not convert the image.'))), 'image/jpeg', COVER_QUALITY),
  );
  return { jpeg: new Uint8Array(await out.arrayBuffer()), url: URL.createObjectURL(out), width, height };
}

type Props = {
  song: SongInfo;
  onClose: () => void;
  /** Called with the song as it is in the file after saving or restoring. */
  onSaved: (song: SongInfo) => void;
};

export function SongEditor({ song, onClose, onSaved }: Props) {
  const [form, setForm] = useState<Form>(() => formFrom(song));
  const [cover, setCover] = useState<CoverEdit>({ kind: 'keep' });
  const [newCover, setNewCover] = useState<{ url: string; width: number; height: number } | null>(null);
  /** The lyrics in the file, null while loading, and as they are in the text box. */
  const [savedLyrics, setSavedLyrics] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [backup, setBackup] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // A different song (or the same one after saving) starts fresh.
  useEffect(() => {
    setForm(formFrom(song));
    setCover({ kind: 'keep' });
    setNewCover(null);
    setError(null);
    window.api.hasBackup(song.id).then(setBackup);
    setSavedLyrics(null);
    setLyrics('');
    let current = true;
    window.api.getLyrics(song.id).then((text) => {
      if (!current) return;
      setSavedLyrics(text);
      setLyrics(text);
    });
    return () => {
      current = false;
    };
  }, [song]);

  // "Saved." belongs to the song it was shown for.
  useEffect(() => setNotice(null), [song.id]);

  // Free the preview image's memory when it's replaced or the editor closes.
  useEffect(() => () => void (newCover && URL.revokeObjectURL(newCover.url)), [newCover]);

  // Escape closes the editor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const original = formFrom(song);
  const lyricsChanged = savedLyrics !== null && lyrics.trim() !== savedLyrics;
  const dirty = lyricsChanged || cover.kind !== 'keep' || (Object.keys(form) as (keyof Form)[]).some((k) => form[k] !== original[k]);

  async function applyImage(blob: Blob | null | undefined) {
    if (!blob) return;
    if (!blob.type.startsWith('image/')) {
      setError('That file is not an image.');
      return;
    }
    try {
      const converted = await toCoverJpeg(blob);
      setCover({ kind: 'set', jpeg: converted.jpeg });
      setNewCover({ url: converted.url, width: converted.width, height: converted.height });
      setError(null);
    } catch {
      setError("That image couldn't be opened. Try a JPEG, PNG or WebP file.");
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    applyImage(e.dataTransfer.files[0]);
  };

  // Ctrl+V anywhere in the editor pastes a copied image as the cover (unless typing in a field).
  const onPaste = (e: ClipboardEvent) => {
    const image = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'));
    if (image) {
      e.preventDefault();
      applyImage(image.getAsFile());
    }
  };

  function fillFromFileName() {
    const guess = guessFromFileName(song.fileName);
    setForm((f) => ({ ...f, title: guess.title, artist: guess.artist ?? f.artist }));
  }

  async function save() {
    let edit: SongEdit;
    try {
      edit = {
        title: form.title,
        artist: form.artist,
        album: form.album,
        albumArtist: form.albumArtist,
        genre: form.genre,
        trackNumber: parseNumber(form.trackNumber, 'Track', 1, 999),
        trackTotal: parseNumber(form.trackTotal, 'Track total', 1, 999),
        discNumber: parseNumber(form.discNumber, 'Disc', 1, 99),
        discTotal: parseNumber(form.discTotal, 'Disc total', 1, 99),
        year: parseNumber(form.year, 'Year', 1000, 2999),
        compilation: form.compilation,
        cover,
        lyrics: lyricsChanged ? lyrics : undefined,
      };
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    setSaving(true);
    setError(null);
    const result = await window.api.saveSong(song.id, edit);
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice(result.changed ? 'Saved.' : 'Nothing changed.');
    onSaved(result.song);
  }

  async function restore() {
    if (!confirm('Put back the original file, as it was before the first edit in this app? Your changes to this song will be lost.')) return;
    setSaving(true);
    const result = await window.api.restoreSong(song.id);
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setNotice('Original restored.');
    onSaved(result.song);
  }

  const coverUrl =
    cover.kind === 'set' && newCover
      ? newCover.url
      : cover.kind === 'keep' && song.hasCover
        ? `cover://song/${encodeURIComponent(song.id)}?v=${Math.round(song.modifiedMs)}`
        : null;

  return (
    <div className="editor-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="editor" onPaste={onPaste} aria-label="Edit song">
        <header className="editor-header">
          <div className="editor-heading">
            <span className="label">Edit song</span>
            <span className="path" title={song.id}>
              {song.id}
            </span>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close" title="Close (Esc)">
            ✕
          </button>
        </header>

        <div className="editor-body">
          <div
            className={`cover-picker ${dragging ? 'dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            {coverUrl ? <img className="cover-large" src={coverUrl} alt="Cover" /> : <div className="cover-large placeholder">♪</div>}
            <div className="cover-actions">
              <p className="muted small">
                {cover.kind === 'set' && newCover
                  ? `New cover, ${newCover.width}×${newCover.height}. Saved as JPEG.`
                  : cover.kind === 'remove'
                    ? 'The cover will be removed.'
                    : 'Drop an image here, paste one (Ctrl+V), or choose a file.'}
              </p>
              <div className="row">
                <button className="button" onClick={() => fileInput.current?.click()}>
                  Choose image…
                </button>
                {(song.hasCover || cover.kind === 'set') && cover.kind !== 'remove' && (
                  <button className="button" onClick={() => setCover({ kind: 'remove' })}>
                    Remove cover
                  </button>
                )}
                {cover.kind !== 'keep' && (
                  <button className="button" onClick={() => setCover({ kind: 'keep' })}>
                    Undo
                  </button>
                )}
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  applyImage(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="fields">
            <label className="field wide">
              <span>Title</span>
              <input value={form.title} onChange={set('title')} placeholder={song.fileName} autoFocus />
            </label>
            <label className="field wide">
              <span>Artist</span>
              <input value={form.artist} onChange={set('artist')} />
            </label>
            <div className="wide fill-row">
              <button className="link-button" onClick={fillFromFileName} title={`Uses "${song.fileName}"`}>
                Fill title and artist from the file name
              </button>
            </div>
            <label className="field wide">
              <span>Album</span>
              <input value={form.album} onChange={set('album')} />
            </label>
            <label className="field wide">
              <span>Album artist</span>
              <input value={form.albumArtist} onChange={set('albumArtist')} placeholder="Same as artist if empty" />
            </label>
            <label className="field">
              <span>Track</span>
              <span className="pair">
                <input value={form.trackNumber} onChange={set('trackNumber')} inputMode="numeric" />
                <span className="muted">of</span>
                <input value={form.trackTotal} onChange={set('trackTotal')} inputMode="numeric" />
              </span>
            </label>
            <label className="field">
              <span>Disc</span>
              <span className="pair">
                <input value={form.discNumber} onChange={set('discNumber')} inputMode="numeric" />
                <span className="muted">of</span>
                <input value={form.discTotal} onChange={set('discTotal')} inputMode="numeric" />
              </span>
            </label>
            <label className="field">
              <span>Year</span>
              <input value={form.year} onChange={set('year')} inputMode="numeric" />
            </label>
            <label className="field">
              <span>Genre</span>
              <input value={form.genre} onChange={set('genre')} />
            </label>
            <label className="check wide">
              <input type="checkbox" checked={form.compilation} onChange={set('compilation')} />
              <span>
                Part of a compilation
                <span className="muted small"> · groups the song under "Various Artists" on the phone</span>
              </span>
            </label>
            <label className="field wide">
              <span>Lyrics{song.lyrics === 'synced' && ' · the times in [ ] make them follow the music'}</span>
              <textarea
                className="lyrics-text"
                value={lyrics}
                onChange={(e) => setLyrics(e.target.value)}
                disabled={savedLyrics === null}
                placeholder="None yet. Paste them here, or use Lyrics… above the song list."
                spellCheck={false}
              />
            </label>
          </div>
        </div>

        <footer className="editor-footer">
          {error ? <p className="error">{error}</p> : notice && !dirty ? <p className="ok">{notice}</p> : <span />}
          <div className="row">
            <button className="button" onClick={() => window.api.showSongInFolder(song.id)}>
              Show in Explorer
            </button>
            {backup && (
              <button className="button" onClick={restore} disabled={saving} title="Put back the file as it was before the first edit">
                Restore original
              </button>
            )}
            <button className="button primary-inline" onClick={save} disabled={saving || !dirty}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </footer>
      </aside>
    </div>
  );
}
