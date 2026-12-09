import { useCallback, useEffect, useState } from 'react';
import type { FolderSummary, MusicFolderState } from '../../../shared/api';

export function LibraryScreen() {
  const [folder, setFolder] = useState<MusicFolderState | null>(null);
  const [summary, setSummary] = useState<FolderSummary | null>(null);
  const [scanning, setScanning] = useState(false);

  const scan = useCallback(async () => {
    setScanning(true);
    try {
      setSummary(await window.api.summarizeMusicFolder());
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    window.api.getMusicFolder().then(setFolder);
  }, []);

  // Rescan whenever the chosen folder changes.
  useEffect(() => {
    setSummary(null);
    if (folder?.path && !folder.missing) scan();
  }, [folder?.path, folder?.missing, scan]);

  const choose = async () => setFolder(await window.api.chooseMusicFolder());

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
          <button className="button" onClick={scan} disabled={scanning}>
            Rescan
          </button>
          <button className="button" onClick={choose}>
            Change…
          </button>
        </div>
      </div>

      <div className="summary">
        {scanning || !summary ? (
          <p className="muted">Looking for songs…</p>
        ) : summary.songs === 0 ? (
          <>
            <p className="summary-count">No songs found</p>
            <p className="muted">
              There are no audio files (MP3, M4A, FLAC, OGG, OPUS, WAV) in this folder or the folders inside it.
            </p>
          </>
        ) : (
          <>
            <p className="summary-count">
              {summary.songs} {summary.songs === 1 ? 'song' : 'songs'} found
            </p>
            <p className="muted">{describeLocation(summary)}</p>
            <p className="muted">{describeTypes(summary.byType)}</p>
            <p className="muted next-step">The song list with title, artist and album comes in the next step.</p>
          </>
        )}
      </div>
    </>
  );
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
