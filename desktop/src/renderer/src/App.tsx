import { useEffect, useState } from 'react';
import { LibraryScreen } from './screens/LibraryScreen';

type Section = 'library' | 'tags' | 'sync';

const SECTIONS: { id: Section; label: string; icon: string; ready: boolean }[] = [
  { id: 'library', label: 'Library', icon: '♪', ready: true },
  { id: 'tags', label: 'Song info', icon: '✎', ready: false },
  { id: 'sync', label: 'Sync to phone', icon: '⇄', ready: false },
];

export function App() {
  const [section, setSection] = useState<Section>('library');
  const [version, setVersion] = useState('');

  useEffect(() => {
    window.api.getVersion().then(setVersion);
  }, []);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-badge">♪</span>
          <span>Offline Music</span>
        </div>
        <nav>
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              className={`nav-item ${section === s.id ? 'active' : ''}`}
              onClick={() => setSection(s.id)}
            >
              <span className="nav-icon">{s.icon}</span>
              {s.label}
              {!s.ready && <span className="soon">soon</span>}
            </button>
          ))}
        </nav>
        <div className="version">Desktop v{version}</div>
      </aside>

      <main className="content">
        <h1>{SECTIONS.find((s) => s.id === section)?.label}</h1>
        {/* Stays loaded while another section is open, so the music keeps playing. */}
        <div hidden={section !== 'library'}>
          <LibraryScreen />
        </div>
        {section !== 'library' && (
          <div className="empty">
            <p className="empty-title">Nothing here yet</p>
            <p className="muted">This section is coming in a later step.</p>
          </div>
        )}
      </main>
    </div>
  );
}
