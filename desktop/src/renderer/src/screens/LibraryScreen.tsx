import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  FolderSummary,
  Identification,
  LibraryScan,
  MusicFolderState,
  ScanProgress,
  SongInfo,
  SongProblem,
} from '../../../shared/api';
import { EvenVolumePanel } from './EvenVolumePanel';
import { IdentifyPanel } from './IdentifyPanel';
import { LyricsPanel } from './LyricsPanel';
import { PlayerBar } from './PlayerBar';
import { SongEditor } from './SongEditor';
import { coverUrl, usePlayer } from '../usePlayer';

/** Short labels for the problem badges, in the order they're shown. */
const PROBLEM_LABELS: Record<SongProblem, string> = {
  unreadable: "Can't read",
  'no-title': 'No title',
  'title-looks-wrong': 'Title looks wrong',
  'no-artist': 'No artist',
  'no-album': 'No album',
  'no-cover': 'No cover',
  duplicate: 'Duplicate',
};

/** Longer explanations, shown when you point at a badge. */
const PROBLEM_HELP: Record<SongProblem, string> = {
  unreadable: "The file couldn't be read. It may be damaged or not really an audio file.",
  'no-title': 'No title tag. The phone shows the file name instead.',
  'title-looks-wrong': 'The title still has video leftovers like "(Official Video)" or a YouTube id, or the whole "Artist - Title" file name.',
  'no-artist': 'No artist tag. The phone shows "Unknown artist".',
  'no-album': 'No album tag. The phone groups it under "Unknown album".',
  'no-cover': 'No cover image inside the file.',
  duplicate: 'Another file has exactly the same audio, so the phone lists this song twice.',
};

type Filter = 'all' | 'attention' | 'missing-info' | 'title-looks-wrong' | 'no-cover' | 'duplicate' | 'unreadable';

const FILTERS: { id: Filter; label: string; matches: (s: SongInfo) => boolean }[] = [
  { id: 'all', label: 'All songs', matches: () => true },
  { id: 'attention', label: 'Needs attention', matches: (s) => s.problems.length > 0 },
  {
    id: 'missing-info',
    label: 'Missing info',
    matches: (s) => s.problems.some((p) => p === 'no-title' || p === 'no-artist' || p === 'no-album'),
  },
  { id: 'title-looks-wrong', label: 'Title looks wrong', matches: (s) => s.problems.includes('title-looks-wrong') },
  { id: 'no-cover', label: 'No cover', matches: (s) => s.problems.includes('no-cover') },
  { id: 'duplicate', label: 'Duplicates', matches: (s) => s.problems.includes('duplicate') },
  { id: 'unreadable', label: "Can't read", matches: (s) => s.problems.includes('unreadable') },
];

type SortKey = 'file' | 'title' | 'artist' | 'album';

const SORTS: { id: SortKey; label: string }[] = [
  { id: 'file', label: 'File' },
  { id: 'title', label: 'Title' },
  { id: 'artist', label: 'Artist' },
  { id: 'album', label: 'Album' },
];

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Empty values sort last, so songs with missing info don't crowd the top. */
function compareText(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return collator.compare(a, b);
}

function compareSongs(sort: SortKey): (a: SongInfo, b: SongInfo) => number {
  const byFile = (a: SongInfo, b: SongInfo) => collator.compare(a.id, b.id);
  switch (sort) {
    case 'title':
      return (a, b) => compareText(a.title, b.title) || byFile(a, b);
    case 'artist':
      return (a, b) =>
        compareText(a.artist, b.artist) ||
        compareText(a.album, b.album) ||
        (a.trackNumber ?? 0) - (b.trackNumber ?? 0) ||
        byFile(a, b);
    case 'album':
      return (a, b) =>
        compareText(a.album, b.album) ||
        (a.discNumber ?? 0) - (b.discNumber ?? 0) ||
        (a.trackNumber ?? 0) - (b.trackNumber ?? 0) ||
        byFile(a, b);
    default:
      return byFile;
  }
}

const NO_SONGS: SongInfo[] = [];

export function LibraryScreen() {
  const [folder, setFolder] = useState<MusicFolderState | null>(null);
  const [scan, setScan] = useState<LibraryScan | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<SortKey>('file');
  const [search, setSearch] = useState('');
  /** The song open in the editor. */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [identifyOpen, setIdentifyOpen] = useState(false);
  const [evenVolumeOpen, setEvenVolumeOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  /** Results of the last Identify run, kept while the panel is closed. */
  const [identified, setIdentified] = useState<Identification[]>([]);

  const rescan = useCallback(async () => {
    setScanning(true);
    setProgress(null);
    try {
      setScan(await window.api.scanLibrary());
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    window.api.getMusicFolder().then(setFolder);
    return window.api.onScanProgress(setProgress);
  }, []);

  // Rescan whenever the chosen folder changes.
  useEffect(() => {
    setScan(null);
    setIdentified([]);
    if (folder?.path && !folder.missing) rescan();
  }, [folder?.path, folder?.missing, rescan]);

  const choose = async () => setFolder(await window.api.chooseMusicFolder());

  // Put a saved song back into the list, as it is in the file now.
  const onSaved = useCallback((saved: SongInfo) => {
    setScan((current) =>
      current ? { ...current, songs: current.songs.map((s) => (s.id === saved.id ? saved : s)) } : current,
    );
  }, []);
  const closeEditor = useCallback(() => setEditingId(null), []);
  const editFromPanel = useCallback((songId: string) => {
    setIdentifyOpen(false);
    setLyricsOpen(false);
    setEditingId(songId);
  }, []);
  const editing = editingId ? scan?.songs.find((s) => s.id === editingId) ?? null : null;

  const songs = scan?.songs ?? NO_SONGS;
  const player = usePlayer(songs);
  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.id, songs.filter(f.matches).length])) as Record<Filter, number>,
    [songs],
  );

  const visible = useMemo(() => {
    const matches = FILTERS.find((f) => f.id === filter)!.matches;
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return songs
      .filter(matches)
      .filter((s) => {
        if (words.length === 0) return true;
        const text = [s.title, s.artist, s.album, s.albumArtist, s.fileName].join(' ').toLowerCase();
        return words.every((w) => text.includes(w));
      })
      .sort(compareSongs(sort));
  }, [songs, filter, search, sort]);

  if (!folder) return null; // Still loading the saved setting (a few milliseconds).

  if (!folder.path) {
    return (
      <div className="empty">
        <p className="empty-title">Choose your music folder</p>
        <p className="muted">Pick the folder where you keep your songs. Folders inside it are included too.</p>
        <button className="button primary" onClick={choose}>
          Choose folder…
        </button>
      </div>
    );
  }

  if (folder.missing) {
    return (
      <div className="empty">
        <p className="empty-title">Music folder not found</p>
        <p className="muted path">{folder.path}</p>
        <p className="muted">It may have been moved or renamed, or it's on a drive that isn't connected.</p>
        <button className="button primary" onClick={choose}>
          Choose another folder…
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="folder-card">
        <div className="folder-info">
          <span className="label">Music folder</span>
          <span className="path" title={folder.path}>
            {folder.path}
          </span>
        </div>
        <div className="folder-actions">
          <button className="button" onClick={() => window.api.openMusicFolder()}>
            Open in Explorer
          </button>
          <button className="button" onClick={rescan} disabled={scanning}>
            Rescan
          </button>
          <button className="button" onClick={choose}>
            Change…
          </button>
        </div>
      </div>

      {scanning || !scan ? (
        <div className="summary">
          <p className="muted">{describeProgress(progress)}</p>
          {progress && progress.total > 0 && (
            <div className="progress">
              <div className="progress-bar" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          )}
        </div>
      ) : scan.summary.songs === 0 ? (
        <div className="summary">
          <p className="summary-count">No songs found</p>
          <p className="muted">
            There are no audio files (MP3, M4A, FLAC, OGG, OPUS, WAV) in this folder or the folders inside it.
          </p>
        </div>
      ) : (
        <>
          <div className="summary compact">
            <p className="summary-count">
              {scan.summary.songs} {scan.summary.songs === 1 ? 'song' : 'songs'}
              {counts.attention > 0 ? (
                <span className="attention"> · {counts.attention} need attention</span>
              ) : (
                <span className="all-good"> · all look good</span>
              )}
            </p>
            <p className="muted">
              {describeLocation(scan.summary)} {describeTypes(scan.summary.byType)}
            </p>
          </div>

          <div className="toolbar">
            <div className="chips">
              {FILTERS.filter((f) => f.id === 'all' || counts[f.id] > 0).map((f) => (
                <button
                  key={f.id}
                  className={`chip ${filter === f.id ? 'active' : ''}`}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label} <span className="chip-count">{counts[f.id]}</span>
                </button>
              ))}
            </div>
            <div className="toolbar-right">
              <button className="button" onClick={() => setIdentifyOpen(true)} title="Find title, artist, album and cover by each song's sound">
                Identify…
              </button>
              <button className="button" onClick={() => setEvenVolumeOpen(true)} title="Measure how loud each song is, for Even volume on the phone">
                Even volume…
              </button>
              <button className="button" onClick={() => setLyricsOpen(true)} title="Find lyrics and save them inside the songs, for the phone">
                Lyrics…
              </button>
              <input
                className="search"
                type="search"
                placeholder="Search title, artist, album, file"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <label className="sort">
                <span className="muted">Sort</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                  {SORTS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {visible.length === 0 ? (
            <p className="muted no-results">No songs match.</p>
          ) : (
            <table className="songs">
              <thead>
                <tr>
                  <th className="col-cover" aria-label="Cover" />
                  <th>Title</th>
                  <th>Artist</th>
                  <th>Album</th>
                  <th className="col-length">Length</th>
                  <th>Problems</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((song) => (
                  <SongRow
                    key={song.id}
                    song={song}
                    current={player.song?.id === song.id}
                    playing={player.song?.id === song.id && player.playing}
                    onPlay={() => player.toggle(song, visible)}
                    onOpen={() => setEditingId(song.id)}
                  />
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      <PlayerBar player={player} />
      {editing && <SongEditor song={editing} onClose={closeEditor} onSaved={onSaved} />}
      {evenVolumeOpen && scan && (
        <EvenVolumePanel songs={scan.songs} onSaved={onSaved} onClose={() => setEvenVolumeOpen(false)} />
      )}
      {lyricsOpen && scan && (
        <LyricsPanel songs={scan.songs} onSaved={onSaved} onEdit={editFromPanel} onClose={() => setLyricsOpen(false)} />
      )}
      {identifyOpen && scan && (
        <IdentifyPanel
          songs={scan.songs}
          visibleIds={visible.map((s) => s.id)}
          results={identified}
          onResults={setIdentified}
          onSaved={onSaved}
          onEdit={editFromPanel}
          onClose={() => setIdentifyOpen(false)}
        />
      )}
    </>
  );
}

function SongRow({
  song,
  current,
  playing,
  onPlay,
  onOpen,
}: {
  song: SongInfo;
  /** This song is in the player, playing or paused. */
  current: boolean;
  playing: boolean;
  onPlay: () => void;
  onOpen: () => void;
}) {
  const duplicateNames = song.duplicateIds.join('\n');

  return (
    <tr className={current ? 'clickable current' : 'clickable'} onClick={onOpen} title="Click to edit">
      <td className="col-cover">
        {song.hasCover ? (
          <img
            className="cover"
            src={coverUrl(song)}
            alt=""
            loading="lazy"
          />
        ) : (
          <div className="cover placeholder">♪</div>
        )}
        {!song.problems.includes('unreadable') && (
          <button
            className="row-play"
            onClick={(e) => {
              e.stopPropagation(); // Clicking the rest of the row opens the editor.
              onPlay();
            }}
            aria-label={`${playing ? 'Pause' : 'Play'} ${song.title ?? song.fileName}`}
            title={playing ? 'Pause' : 'Play'}
          >
            {playing ? '⏸\uFE0E' : '▶\uFE0E'}
          </button>
        )}
      </td>
      <td>
        <div className={song.title ? 'cell-main' : 'cell-main missing'}>{song.title ?? song.fileName}</div>
        <div className="cell-sub" title={song.id}>
          {song.id}
        </div>
      </td>
      <td className={song.artist ? '' : 'missing'} title={song.artist ?? undefined}>
        {song.artist ?? '—'}
      </td>
      <td>
        <div className={song.album ? 'cell-text' : 'cell-text missing'} title={song.album ?? undefined}>
          {song.album ?? '—'}
        </div>
        {song.album && (song.year || song.trackNumber) && (
          <div className="cell-sub">{describeTrack(song)}</div>
        )}
      </td>
      <td className="col-length">{formatDuration(song.durationSec)}</td>
      <td>
        <div className="badges">
          {(Object.keys(PROBLEM_LABELS) as SongProblem[])
            .filter((p) => song.problems.includes(p))
            .map((p) => (
              <span
                key={p}
                className={`badge ${p === 'no-cover' ? 'minor' : ''}`}
                title={p === 'duplicate' ? `${PROBLEM_HELP[p]}\n\nSame audio as:\n${duplicateNames}` : PROBLEM_HELP[p]}
              >
                {PROBLEM_LABELS[p]}
              </span>
            ))}
        </div>
      </td>
    </tr>
  );
}

function describeTrack(song: SongInfo): string {
  const parts: string[] = [];
  if (song.trackNumber) {
    const track = song.trackTotal ? `${song.trackNumber}/${song.trackTotal}` : `${song.trackNumber}`;
    parts.push(song.discNumber && song.discNumber > 1 ? `Disc ${song.discNumber}, track ${track}` : `Track ${track}`);
  }
  if (song.year) parts.push(String(song.year));
  return parts.join(' · ');
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) return '—';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

function describeProgress(progress: ScanProgress | null): string {
  if (!progress || progress.stage === 'finding') return 'Looking for songs…';
  if (progress.stage === 'reading') return `Reading songs… ${progress.done} of ${progress.total}`;
  return `Checking for duplicates… ${progress.done} of ${progress.total}`;
}

function describeLocation(s: FolderSummary): string {
  const sub = `${s.subfolders} ${s.subfolders === 1 ? 'folder' : 'folders'} inside it`;
  if (s.inMainFolder && s.subfolders > 0) return `In the main folder and ${sub}.`;
  if (s.subfolders > 0) return `In ${sub}.`;
  return 'All in the main folder.';
}

function describeTypes(byType: Record<string, number>): string {
  return Object.entries(byType)
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => `${count} ${type.toUpperCase()}`)
    .join(' · ');
}
