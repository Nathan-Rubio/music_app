import { useEffect, useMemo, useState } from 'react';
import type { Identification, IdentifyProgress, SongInfo, Suggestion } from '../../../shared/api';
import { buildClaudeMessage, readClaudeReply, type AskedSong } from '../claudeMessage';

type Scope = 'attention' | 'visible' | 'all';

/** What happened to a suggestion after "Apply". */
type Applied = { ok: true } | { ok: false; error: string };

type Props = {
  songs: SongInfo[];
  /** Songs the list shows right now (its filter and search). */
  visibleIds: string[];
  /** Results of the last run; kept by the Library so closing the panel doesn't lose them. */
  results: Identification[];
  onResults: (results: Identification[]) => void;
  onSaved: (song: SongInfo) => void;
  /** Opens the song editor for a song that wasn't identified. */
  onEdit: (songId: string) => void;
  onClose: () => void;
};

const percent = (score: number) => `${Math.round(score * 100)}%`;

export function IdentifyPanel({ songs, visibleIds, results, onResults, onSaved, onEdit, onClose }: Props) {
  const [key, setKey] = useState<string | null>(null);
  const [keyDraft, setKeyDraft] = useState('');
  const [editingKey, setEditingKey] = useState(false);
  const [scope, setScope] = useState<Scope>('attention');
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<IdentifyProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [applied, setApplied] = useState<Record<string, Applied>>({});
  const [applying, setApplying] = useState(false);
  /** Changes for each run, so the browser doesn't show a cached cover from an older one. */
  const [runId, setRunId] = useState(0);
  /** "Ask Claude": the songs in the copied message, Claude's pasted reply, and what came of it. */
  const [asked, setAsked] = useState<AskedSong[] | null>(null);
  const [reply, setReply] = useState('');
  const [reading, setReading] = useState(false);
  const [claudeNote, setClaudeNote] = useState<{ ok: boolean; lines: string[] } | null>(null);

  useEffect(() => {
    window.api.getAcoustIdKey().then(setKey);
  }, []);

  // Live results while a run goes on.
  useEffect(
    () =>
      window.api.onIdentifyProgress((p) => {
        setProgress(p);
        if (p.result) {
          const result = p.result;
          if (result.suggestion?.sure) setSelected((s) => new Set(s).add(result.songId));
        }
      }),
    [],
  );

  const byId = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs]);
  const attentionIds = useMemo(() => songs.filter((s) => s.problems.length > 0).map((s) => s.id), [songs]);
  const scopes: { id: Scope; label: string; ids: string[] }[] = [
    { id: 'attention', label: 'Songs that need attention', ids: attentionIds },
    { id: 'visible', label: 'Songs shown in the list', ids: visibleIds },
    { id: 'all', label: 'All songs', ids: songs.map((s) => s.id) },
  ];
  const chosen = scopes.find((s) => s.id === scope)!;
  // Start on a choice that has songs in it.
  useEffect(() => {
    if (attentionIds.length === 0) setScope('visible');
  }, [attentionIds.length]);

  async function saveKey() {
    await window.api.setAcoustIdKey(keyDraft);
    setKey(keyDraft.trim());
    setEditingKey(false);
    setError(null);
  }

  async function run() {
    setRunning(true);
    setError(null);
    setSelected(new Set());
    setApplied({});
    setProgress({ done: 0, total: chosen.ids.length, result: null });
    setRunId((n) => n + 1);
    onResults([]);
    const outcome = await window.api.identifySongs(chosen.ids);
    setRunning(false);
    if (!outcome.ok) {
      setError(outcome.message);
      if (outcome.problem === 'bad-key' || outcome.problem === 'no-key') setEditingKey(true);
      return;
    }
    onResults(outcome.results);
  }

  async function askClaude(songIds: string[]) {
    const list = songIds.map((id) => byId.get(id)).filter((s): s is SongInfo => !!s);
    const { text, asked } = buildClaudeMessage(list);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setClaudeNote({ ok: false, lines: ["Couldn't copy to the clipboard. Click the window and try again."] });
      return;
    }
    setAsked(asked);
    setReply('');
    setClaudeNote(null);
  }

  async function readReply() {
    if (!asked) return;
    setReading(true);
    try {
      const read = readClaudeReply(reply, asked);
      const added = await window.api.addClaudeAnswers(read.answers);
      const addedIds = new Set(added.map((r) => r.songId));
      onResults([...results.filter((r) => !addedIds.has(r.songId)), ...added]);
      setSelected((s) => new Set([...s, ...added.filter((r) => r.suggestion?.sure).map((r) => r.songId)]));
      setRunId((n) => n + 1);
      const lines = [
        `Claude suggested ${added.length} of ${asked.length} ${asked.length === 1 ? 'song' : 'songs'}. They're in the list above, marked "Claude".`,
        ...read.problems,
      ];
      if (read.unanswered.length) {
        lines.push(`No answer for: ${read.unanswered.map((a) => a.fileName).join(', ')}. You can edit those by hand.`);
      }
      setClaudeNote({ ok: added.length > 0, lines });
      if (added.length > 0) setAsked(null);
    } catch (e) {
      setClaudeNote({ ok: false, lines: [(e as Error).message] });
    } finally {
      setReading(false);
    }
  }

  async function apply() {
    setApplying(true);
    for (const songId of selected) {
      if (applied[songId]?.ok) continue;
      const result = await window.api.applySuggestion(songId);
      setApplied((a) => ({ ...a, [songId]: result.ok ? { ok: true } : { ok: false, error: result.error } }));
      if (result.ok) onSaved(result.song);
    }
    setApplying(false);
  }

  // While running, show results as they arrive; after, the stored ones.
  const [live, setLive] = useState<Identification[]>([]);
  useEffect(() => {
    if (progress?.result) setLive((l) => [...l.filter((r) => r.songId !== progress.result!.songId), progress.result!]);
    if (progress?.done === 0) setLive([]);
  }, [progress]);
  const shown = running ? live : results;
  const found = shown.filter((r) => r.status === 'found');
  const missing = shown.filter((r) => r.status !== 'found');
  const toApply = [...selected].filter((id) => !applied[id]?.ok && found.some((r) => r.songId === id));

  const toggle = (songId: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(songId)) next.delete(songId);
      else next.add(songId);
      return next;
    });

  const needsKey = key === '' || editingKey;

  return (
    <div className="editor-backdrop centered" onMouseDown={(e) => e.target === e.currentTarget && !running && onClose()}>
      <section className="identify" aria-label="Identify songs">
        <header className="editor-header">
          <div className="editor-heading">
            <span className="label">Identify songs</span>
            <span className="muted small">
              Recognises each song by its sound (AcoustID), then finds its original album on MusicBrainz. Nothing is
              changed until you apply.
            </span>
          </div>
          <button className="icon-button" onClick={onClose} disabled={running} aria-label="Close" title="Close">
            ✕
          </button>
        </header>

        <div className="editor-body">
          {key === null ? null : needsKey ? (
            <div className="key-setup">
              <p>
                <strong>AcoustID key needed.</strong> AcoustID is free. Get a key by registering this app at{' '}
                <a href="https://acoustid.org/new-application" target="_blank" rel="noreferrer">
                  acoustid.org/new-application
                </a>{' '}
                (sign in, enter any name such as "Offline Music", then copy the "API key").
              </p>
              <div className="row">
                <input
                  className="key-input"
                  value={keyDraft}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  placeholder="Paste your AcoustID API key"
                  spellCheck={false}
                />
                <button className="button primary-inline" onClick={saveKey} disabled={!keyDraft.trim()}>
                  Save key
                </button>
                {key && (
                  <button className="button" onClick={() => setEditingKey(false)}>
                    Cancel
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="identify-start">
              <div className="scopes">
                {scopes.map((s) => (
                  <label key={s.id} className="check">
                    <input
                      type="radio"
                      name="scope"
                      checked={scope === s.id}
                      disabled={running || s.ids.length === 0}
                      onChange={() => setScope(s.id)}
                    />
                    <span>
                      {s.label} <span className="muted">({s.ids.length})</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="row">
                {running ? (
                  <button className="button" onClick={() => window.api.cancelIdentify()}>
                    Stop
                  </button>
                ) : (
                  <button className="button primary-inline" onClick={run} disabled={chosen.ids.length === 0}>
                    Identify {chosen.ids.length} {chosen.ids.length === 1 ? 'song' : 'songs'}
                  </button>
                )}
                <button className="link-button" onClick={() => setEditingKey(true)} disabled={running}>
                  Change AcoustID key
                </button>
              </div>
              {chosen.ids.length > 30 && !running && (
                <p className="muted small">About 2 seconds a song: MusicBrainz allows one question per second.</p>
              )}
            </div>
          )}

          {running && progress && (
            <div className="summary">
              <p className="muted">
                Identifying {Math.min(progress.done + 1, progress.total)} of {progress.total}…
              </p>
              <div className="progress">
                <div className="progress-bar" style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} />
              </div>
            </div>
          )}

          {shown.length > 0 && (
            <>
              <p className="identify-count">
                {found.length} found
                {found.some((r) => !r.suggestion!.sure) && (
                  <span className="attention"> · {found.filter((r) => !r.suggestion!.sure).length} unsure</span>
                )}
                {missing.length > 0 && <span className="muted"> · {missing.length} not identified</span>}
              </p>

              {found.length > 0 && (
                <table className="songs suggestions">
                  <thead>
                    <tr>
                      <th className="col-check">
                        <input
                          type="checkbox"
                          aria-label="Select all"
                          checked={found.every((r) => selected.has(r.songId))}
                          onChange={(e) =>
                            setSelected(e.target.checked ? new Set(found.map((r) => r.songId)) : new Set())
                          }
                        />
                      </th>
                      <th className="col-cover" aria-label="Cover" />
                      <th>Now</th>
                      <th>Suggested</th>
                      <th className="col-match">Match</th>
                    </tr>
                  </thead>
                  <tbody>
                    {found.map((r) => (
                      <SuggestionRow
                        key={r.songId}
                        song={byId.get(r.songId)}
                        songId={r.songId}
                        suggestion={r.suggestion!}
                        coverUrl={`cover://suggestion/${encodeURIComponent(r.songId)}?run=${runId}`}
                        checked={selected.has(r.songId)}
                        onToggle={() => toggle(r.songId)}
                        applied={applied[r.songId]}
                        disabled={applying || running}
                        note={r.message}
                      />
                    ))}
                  </tbody>
                </table>
              )}

              {missing.length > 0 && (
                <>
                  <p className="label missing-title">Not identified</p>
                  <ul className="missing-list">
                    {missing.map((r) => {
                      const song = byId.get(r.songId);
                      return (
                        <li key={r.songId}>
                          <span className="cell-text" title={r.songId}>
                            {song?.title ?? song?.fileName ?? r.songId}
                          </span>
                          <span className="muted small">{r.message}</span>
                          <button className="link-button" onClick={() => onEdit(r.songId)} disabled={running}>
                            Edit by hand
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </>
          )}

          {!running && (missing.length > 0 || asked || claudeNote) && (
            <div className="ask-claude">
              {!asked ? (
                <div className="row">
                  {missing.length > 0 && (
                    <button className="button" onClick={() => askClaude(missing.map((r) => r.songId))}>
                      Ask Claude about {missing.length === 1 ? 'this song' : `these ${missing.length} songs`}
                    </button>
                  )}
                  <span className="muted small">
                    Copies a message for the Claude app; you paste its reply back here. Free with your Claude plan.
                  </span>
                </div>
              ) : (
                <>
                  <ol className="steps">
                    <li>
                      The message for Claude is copied. Paste it into a new chat in the Claude app (Ctrl+V) and send
                      it.
                    </li>
                    <li>When Claude has answered, copy its whole reply and paste it below.</li>
                  </ol>
                  <textarea
                    className="reply"
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder="Paste Claude's reply here"
                    spellCheck={false}
                  />
                  <div className="row">
                    <button className="button primary-inline" onClick={readReply} disabled={!reply.trim() || reading}>
                      {reading ? 'Reading…' : 'Use the reply'}
                    </button>
                    <button className="button" onClick={() => askClaude(asked.map((a) => a.songId))}>
                      Copy the message again
                    </button>
                    <button className="button" onClick={() => setAsked(null)}>
                      Cancel
                    </button>
                  </div>
                </>
              )}
              {claudeNote && (
                <div className={claudeNote.ok ? 'small' : 'small error'}>
                  {claudeNote.lines.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="editor-footer">
          {error ? <p className="error">{error}</p> : <span className="muted small">{footerHint(found.length, toApply.length)}</span>}
          {found.length > 0 && (
            <button
              className="button primary-inline"
              onClick={apply}
              disabled={applying || running || toApply.length === 0}
            >
              {applying ? 'Applying…' : `Apply ${toApply.length} ${toApply.length === 1 ? 'suggestion' : 'suggestions'}`}
            </button>
          )}
        </footer>
      </section>
    </div>
  );
}

function footerHint(found: number, toApply: number): string {
  if (found === 0) return 'Each original file is backed up before it is changed.';
  if (toApply === 0) return 'Tick the suggestions to write into the files.';
  return 'Writes title, artist, album, track, year and cover. Originals are backed up.';
}

function SuggestionRow(props: {
  song: SongInfo | undefined;
  songId: string;
  suggestion: Suggestion;
  coverUrl: string;
  checked: boolean;
  onToggle: () => void;
  applied: Applied | undefined;
  disabled: boolean;
  /** Claude's note on a suggestion it's sure about. */
  note: string | null;
}) {
  const { song, songId, suggestion: s, coverUrl, checked, onToggle, applied, disabled, note } = props;
  const track = s.trackNumber ? `Track ${s.trackNumber}${s.trackTotal ? `/${s.trackTotal}` : ''}` : null;
  const disc = s.discNumber ? `Disc ${s.discNumber}` : null;
  const details = [s.releaseType, disc, track, s.year].filter(Boolean).join(' · ');
  const now = song
    ? [song.title ?? song.fileName, song.artist, song.album].filter(Boolean).join(' — ')
    : songId;
  return (
    <tr className={applied?.ok ? 'done' : ''}>
      <td className="col-check">
        {applied?.ok ? (
          <span className="ok" title="Written into the file">
            ✓
          </span>
        ) : (
          <input type="checkbox" checked={checked} onChange={onToggle} disabled={disabled} aria-label="Apply this" />
        )}
      </td>
      <td className="col-cover">
        {s.hasCover ? <img className="cover" src={coverUrl} alt="" loading="lazy" /> : <div className="cover placeholder">♪</div>}
      </td>
      <td>
        <div className="stack">
          <span className="cell-text muted" title={now}>
            {now}
          </span>
          <span className="cell-sub" title={songId}>
            {songId}
          </span>
        </div>
      </td>
      <td>
        <div className="stack">
          <span className="cell-text" title={`${s.title} — ${s.artist}`}>
            <strong>{s.title}</strong> — {s.artist}
          </span>
          <span className="cell-text cell-sub" title={s.album}>
            {s.album || 'No album'}
            {details && ` · ${details}`}
          </span>
          {applied && !applied.ok && <span className="error small">{applied.error}</span>}
          {s.doubt && !applied?.ok && <span className="attention small">⚠ Unsure: {s.doubt}</span>}
          {note && !applied?.ok && <span className="muted small">{note}</span>}
        </div>
      </td>
      <td className="col-match">
        {s.score === null ? (
          <span className={`badge ${s.sure ? 'minor' : ''}`} title="Suggested by Claude, from its reply">
            Claude
          </span>
        ) : (
          <span className={`badge ${s.sure ? 'minor' : ''}`} title="How closely the sound matched">
            {percent(s.score)}
          </span>
        )}
      </td>
    </tr>
  );
}
