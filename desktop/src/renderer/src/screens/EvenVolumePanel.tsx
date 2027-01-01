import { useEffect, useState } from 'react';
import type { MeasureProgress, MeasureRun, SongInfo } from '../../../shared/api';

type Props = {
  songs: SongInfo[];
  onSaved: (song: SongInfo) => void;
  onClose: () => void;
};

const count = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

/** Measures how loud the songs are, so the phone can play them all at a similar volume. */
export function EvenVolumePanel({ songs, onSaved, onClose }: Props) {
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<MeasureProgress | null>(null);
  const [result, setResult] = useState<MeasureRun | null>(null);

  useEffect(
    () =>
      window.api.onMeasureProgress((p) => {
        setProgress(p);
        if (p.song) onSaved(p.song);
      }),
    [onSaved],
  );

  const mp3s = songs.filter((s) => s.type === 'mp3' && !s.problems.includes('unreadable'));
  const waiting = mp3s.filter((s) => !s.loudnessMeasured);
  const others = songs.length - mp3s.length;

  async function run() {
    setRunning(true);
    setStopping(false);
    setProgress(null);
    setResult(null);
    try {
      setResult(await window.api.measureLoudness(waiting.map((s) => s.id)));
    } catch (e) {
      setResult({ ok: false, error: (e as Error).message });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="editor-backdrop centered" onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <section className="identify even-volume" aria-label="Even volume">
        <header className="editor-header">
          <div className="editor-heading">
            <span className="label">Even volume</span>
            <span className="muted small">
              Measures how loud each song is and saves the number in its tags. The sound itself isn't changed. Then turn
              on Even volume on the phone: Effects → Equalizer.
            </span>
          </div>
          <button className="icon-button" onClick={onClose} disabled={running} aria-label="Close" title="Close">
            ✕
          </button>
        </header>

        <div className="editor-body">
          <p className="identify-count">
            {mp3s.length - waiting.length} of {count(mp3s.length)} measured
          </p>

          {running ? (
            <>
              <div className="progress">
                <div
                  className="progress-bar"
                  style={{ width: `${((progress?.done ?? 0) / Math.max(progress?.total ?? 1, 1)) * 100}%` }}
                />
              </div>
              <div className="row">
                <button
                  className="button"
                  disabled={stopping}
                  onClick={() => {
                    setStopping(true);
                    window.api.cancelMeasure();
                  }}
                >
                  {stopping ? 'Stopping…' : 'Stop'}
                </button>
              </div>
            </>
          ) : waiting.length > 0 ? (
            <>
              <p className="muted small">
                Each original is copied to the backup folder first, if it isn't there yet. The files change, so Syncthing
                sends them to the phone again.
              </p>
              <div className="row">
                <button className="button primary-inline" onClick={run}>
                  Measure {count(waiting.length)}
                </button>
              </div>
            </>
          ) : (
            mp3s.length > 0 && <p className="ok">All done. Nothing left to measure.</p>
          )}

          {result && !result.ok && <p className="error">{result.error}</p>}
          {result?.ok && (
            <p className="muted">
              {count(result.measured)} measured{result.cancelled ? ', then stopped' : ''}.
            </p>
          )}
          {result?.ok && result.failed.length > 0 && (
            <ul className="missing-list">
              {result.failed.map((f) => (
                <li key={f.songId}>
                  <span>{f.songId}</span> <span className="error">{f.error}</span>
                </li>
              ))}
            </ul>
          )}
          {others > 0 && <p className="muted small">{count(others)} skipped: only readable MP3 files can be measured.</p>}
        </div>
      </section>
    </div>
  );
}
