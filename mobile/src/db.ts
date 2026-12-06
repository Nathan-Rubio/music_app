import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * Local database (a file inside the app's private storage).
 * Holds playlists and small settings like shuffle/repeat.
 */

export type Playlist = {
  id: number;
  name: string;
  /** Set for built-in playlists that can't be renamed or deleted, e.g. "favorites". */
  systemKey: string | null;
  /** Track IDs in playlist order. */
  trackIds: string[];
};

let dbPromise: Promise<SQLiteDatabase> | null = null;

function getDb(): Promise<SQLiteDatabase> {
  if (!dbPromise) dbPromise = openAndMigrate();
  return dbPromise;
}

/**
 * Each entry upgrades the database by one version. Never edit an entry once it
 * has shipped; add a new one instead, so existing installs upgrade cleanly.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE playlists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE playlist_tracks (
    playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    PRIMARY KEY (playlist_id, track_id)
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // v2: built-in Favorites playlist.
  `
  ALTER TABLE playlists ADD COLUMN system_key TEXT;
  INSERT INTO playlists (name, created_at, system_key) VALUES ('Favorites', 0, 'favorites');
  `,
  // v3: songs the user chose to hide from the library.
  `
  CREATE TABLE hidden_tracks (
    track_id TEXT PRIMARY KEY,
    hidden_at INTEGER NOT NULL
  );
  `,
];

async function openAndMigrate(): Promise<SQLiteDatabase> {
  const db = await openDatabaseAsync('music.db');
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    const sql = MIGRATIONS[version];
    const target = version + 1;
    // The version bump is inside the same transaction, so a migration either
    // fully applies or not at all (e.g. if the app is killed halfway).
    await db.withTransactionAsync(async () => {
      await db.execAsync(sql);
      await db.execAsync(`PRAGMA user_version = ${target}`);
    });
    version = target;
  }
  return db;
}

// ---- Playlists ----

export async function getPlaylists(): Promise<Playlist[]> {
  const db = await getDb();
  // Built-in playlists first, then the rest alphabetically.
  const lists = await db.getAllAsync<{ id: number; name: string; system_key: string | null }>(
    'SELECT id, name, system_key FROM playlists ORDER BY system_key IS NULL, name COLLATE NOCASE',
  );
  const rows = await db.getAllAsync<{ playlist_id: number; track_id: string }>(
    'SELECT playlist_id, track_id FROM playlist_tracks ORDER BY playlist_id, position',
  );
  const byPlaylist = new Map<number, string[]>();
  for (const r of rows) {
    const ids = byPlaylist.get(r.playlist_id) ?? [];
    ids.push(r.track_id);
    byPlaylist.set(r.playlist_id, ids);
  }
  return lists.map((l) => ({
    id: l.id,
    name: l.name,
    systemKey: l.system_key,
    trackIds: byPlaylist.get(l.id) ?? [],
  }));
}

export async function createPlaylist(name: string): Promise<number> {
  const db = await getDb();
  const result = await db.runAsync(
    'INSERT INTO playlists (name, created_at) VALUES (?, ?)',
    name,
    Date.now(),
  );
  return result.lastInsertRowId;
}

export async function renamePlaylist(id: number, name: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE playlists SET name = ? WHERE id = ?', name, id);
}

export async function deletePlaylist(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM playlists WHERE id = ?', id);
}

/** Adds a song at the end of the playlist. Does nothing if it's already there. */
export async function addTrackToPlaylist(playlistId: number, trackId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR IGNORE INTO playlist_tracks (playlist_id, track_id, position)
     VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM playlist_tracks WHERE playlist_id = ?))`,
    playlistId,
    trackId,
    playlistId,
  );
}

export async function removeTrackFromPlaylist(playlistId: number, trackId: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?',
    playlistId,
    trackId,
  );
}

/** Saves a new song order for a playlist. `trackIds` must be the full list. */
export async function reorderPlaylist(playlistId: number, trackIds: string[]): Promise<void> {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < trackIds.length; i++) {
      await db.runAsync(
        'UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?',
        i,
        playlistId,
        trackIds[i],
      );
    }
  });
}

// ---- Hidden songs ----

export async function getHiddenTrackIds(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ track_id: string }>(
    'SELECT track_id FROM hidden_tracks ORDER BY hidden_at DESC',
  );
  return rows.map((r) => r.track_id);
}

export async function setTrackHidden(trackId: string, hidden: boolean): Promise<void> {
  const db = await getDb();
  if (hidden) {
    await db.runAsync(
      'INSERT OR REPLACE INTO hidden_tracks (track_id, hidden_at) VALUES (?, ?)',
      trackId,
      Date.now(),
    );
  } else {
    await db.runAsync('DELETE FROM hidden_tracks WHERE track_id = ?', trackId);
  }
}

// ---- Settings ----

export async function getSetting(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}
