import { useEffect, useState } from 'react';
import type { LyricsProgress, LyricsRun, SongInfo } from '../../../shared/api';

type Props = {
  songs: SongInfo[];
  onSaved: (song: SongInfo) => void;
  onEdit: (songId: string) => void;
  onClose: () => void;
};

const count = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

/** Finds lyrics online and saves them inside the songs, so the phone can show them offline. */
export function LyricsPanel({ songs, onSaved, onEdit, onClose }: Props) {
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<LyricsProgress | null>(null);
  const [result, setResult] = useState<LyricsRun | null>(null);

  useEffect(
    () =>
      window.api.onLyricsProgress((p) => {
        setProgress(p);
        if (p.song) onSaved(p.song);
      }),
    [onSaved],
  );

  // The phone app reads lyrics from MP3 files only.
  const mp3s = songs.filter((s) => s.type === 'mp3' && !s.problems.includes('unreadable'));
  const waiting = mp3s.filter((s) => s.lyrics === 'none');
  const synced = mp3s.filter((s) => s.lyrics === 'synced').length;
  const names = new Map(songs.map((s) => [s.id, [s.artist, s.title ?? s.fileName].filter(Boolean).join(' – ')]));

  async function run() {
    setRunning(true);
    setStopping(false);
    setProgress(null);
    setResult(null);
    try {
      setResult(await window.api.findLyrics(waiting.map((s) => s.id)));
    } catch (e) {
      setResult({ ok: false, error: (e as Error).message });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="editor-backdrop centered" onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <section className="identify lyrics-panel" aria-label="Lyrics">
        <header className="editor-header">
          <div className="editor-heading">
            <span className="label">Lyrics</span>
            <span className="muted small">
              Looks up each song's title and artist on LRCLIB, a free lyrics service, and saves the lyrics inside the
              file. The sound isn't changed.
            </span>
          </div>
          <button className="icon-button" onClick={onClose} disabled={running} aria-label="Close" title="Close">
            ✕
          </button>
        </header>

        <div className="editor-body">
          <p className="identify-count">
            {mp3s.length - waiting.length} of {count(mp3s.length)} have lyrics
            {synced > 0 && <span className="muted"> · {synced} follow the music line by line</span>}
          </p>

          {running ? (
            <>
              <p className="muted small">
                {progress?.done ?? 0} of {progress?.total ?? waiting.length} looked up
              </p>
              <div className="progress">
                <div
                  className="progress-bar"
                  style={{ width: `${((progress?.done ?? 0) / Math.max(progress?.total ?? 1, 1)) * 100}%` }}
                />
              </div>
              <div className="row lyrics-stop">
                <button
                  className="button"
                  disabled={stopping}
                  onClick={() => {
                    setStopping(true);
                    window.api.cancelLyrics();
                  }}
                >
                  {stopping ? 'Stopping…' : 'Stop'}
                </button>
              </div>
            </>
          ) : (
            waiting.length > 0 && (
              <>
                <p className="muted small">
                  Each original is copied to the backup folder first, if it isn't there yet. Changed files are sent to
                  the phone again by Syncthing.
                </p>
                <div className="row">
                  <button className="button primary-inline" onClick={run}>
                    Find lyrics for {count(waiting.length)}
                  </button>
                </div>
              </>
            )
          )}

          {result && !result.ok && <p className="error">{result.error}</p>}
          {result?.ok && (
            <>
              <p className="ok">
                Lyrics added to {count(result.synced + result.plain)}
                {result.cancelled ? ', then stopped' : ''}.
              </p>
              {result.instrumental > 0 && <p className="muted small">{count(result.instrumental)} marked as instrumental.</p>}
              {result.failed.length > 0 && (
                <ul className="missing-list">
                  {result.failed.map((f) => (
                    <li key={f.songId}>
                      <span>{names.get(f.songId)}</span> <span className="error">{f.error}</span>
                    </li>
                  ))}
                </ul>
              )}
              {result.notFound.length > 0 && (
                <>
                  <strong className="missing-title">No lyrics found for {count(result.notFound.length)}</strong>
                  <p className="muted small">Some have no singing. For the others, you can paste the lyrics yourself.</p>
                  <ul className="missing-list">
                    {result.notFound.map((id) => (
                      <li key={id} className="lyrics-missing">
                        <span>{names.get(id)}</span>
                        <button className="link-button" onClick={() => onEdit(id)}>
                          Add by hand
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
