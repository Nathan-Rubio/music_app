import { coverUrl, type Player } from '../usePlayer';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** The song that is playing, at the bottom of the window. */
export function PlayerBar({ player }: { player: Player }) {
  const { song, playing, time, duration, volume, error } = player;
  if (!song) return null;
  return (
    <section className="player" aria-label="Player">
      {song.hasCover ? <img className="cover" src={coverUrl(song)} alt="" /> : <div className="cover placeholder">♪</div>}
      <div className="player-song">
        <div className="cell-main">{song.title ?? song.fileName}</div>
        <div className={error ? 'cell-sub error' : 'cell-sub'}>{error ?? song.artist ?? 'Unknown artist'}</div>
      </div>
      <div className="player-buttons">
        <button className="icon-button" onClick={player.previous} aria-label="Previous" title="Previous">
          ⏮&#xFE0E;
        </button>
        <button className="play-button" onClick={player.togglePlay} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'}>
          {playing ? '⏸\uFE0E' : '▶\uFE0E'}
        </button>
        <button className="icon-button" onClick={player.next} disabled={!player.hasNext} aria-label="Next" title="Next">
          ⏭&#xFE0E;
        </button>
      </div>
      <span className="player-time">{clock(time)}</span>
      <input
        className="player-seek"
        type="range"
        min={0}
        max={duration || 1}
        step={0.1}
        value={Math.min(time, duration || 1)}
        onChange={(e) => player.seek(Number(e.target.value))}
        aria-label="Position"
      />
      <span className="player-time">{clock(duration)}</span>
      <input
        className="player-volume"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={(e) => player.setVolume(Number(e.target.value))}
        aria-label="Volume"
        title="Volume"
      />
      <button className="icon-button" onClick={player.stop} aria-label="Close player" title="Stop and close">
        ✕
      </button>
    </section>
  );
}
