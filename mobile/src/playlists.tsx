import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as db from './db';
import type { Playlist } from './db';

type PlaylistsContextValue = {
  playlists: Playlist[];
  /** The built-in Favorites playlist (null only while loading). */
  favorites: Playlist | null;
  isFavorite: (trackId: string) => boolean;
  toggleFavorite: (trackId: string) => Promise<boolean>;
  create: (name: string) => Promise<number>;
  rename: (id: number, name: string) => Promise<void>;
  remove: (id: number) => Promise<void>;
  addTrack: (playlistId: number, trackId: string) => Promise<void>;
  removeTrack: (playlistId: number, trackId: string) => Promise<void>;
  /**
   * Saves a new order. `visibleTrackIds` are the songs shown on screen; songs
   * missing from the phone (deleted files) are kept at the end.
   */
  reorder: (playlistId: number, visibleTrackIds: string[]) => Promise<void>;
};

const PlaylistsContext = createContext<PlaylistsContextValue | null>(null);

export const FAVORITES_KEY = 'favorites';

/** Loads playlists from the database and reloads them after every change. */
export function PlaylistsProvider({ children }: { children: React.ReactNode }) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);

  const reload = useCallback(async () => {
    try {
      setPlaylists(await db.getPlaylists());
    } catch (e) {
      console.warn('Failed to load playlists', e);
    }
  }, []);

  useEffect(() => {
    reload();
    // Saved songs may be renamed to their stable keys after a scan.
    return db.onTrackIdsMigrated(reload);
  }, [reload]);

  const favorites = useMemo(() => playlists.find((p) => p.systemKey === FAVORITES_KEY) ?? null, [playlists]);
  const favoriteIds = useMemo(() => new Set(favorites?.trackIds ?? []), [favorites]);

  const value = useMemo<PlaylistsContextValue>(
    () => ({
      playlists,
      favorites,
      isFavorite: (trackId) => favoriteIds.has(trackId),
      toggleFavorite: async (trackId) => {
        if (!favorites) return false;
        const adding = !favoriteIds.has(trackId);
        if (adding) await db.addTrackToPlaylist(favorites.id, trackId);
        else await db.removeTrackFromPlaylist(favorites.id, trackId);
        await reload();
        return adding;
      },
      create: async (name) => {
        const id = await db.createPlaylist(name);
        await reload();
        return id;
      },
      rename: async (id, name) => {
        await db.renamePlaylist(id, name);
        await reload();
      },
      remove: async (id) => {
        await db.deletePlaylist(id);
        await reload();
      },
      addTrack: async (playlistId, trackId) => {
        await db.addTrackToPlaylist(playlistId, trackId);
        await reload();
      },
      removeTrack: async (playlistId, trackId) => {
        await db.removeTrackFromPlaylist(playlistId, trackId);
        await reload();
      },
      reorder: async (playlistId, visibleTrackIds) => {
        const playlist = playlists.find((p) => p.id === playlistId);
        if (!playlist) return;
        const visible = new Set(visibleTrackIds);
        const hidden = playlist.trackIds.filter((id) => !visible.has(id));
        // Show the new order right away, then save it.
        const trackIds = [...visibleTrackIds, ...hidden];
        setPlaylists((lists) => lists.map((p) => (p.id === playlistId ? { ...p, trackIds } : p)));
        await db.reorderPlaylist(playlistId, trackIds);
        await reload();
      },
    }),
    [playlists, favorites, favoriteIds, reload],
  );

  return <PlaylistsContext.Provider value={value}>{children}</PlaylistsContext.Provider>;
}

export function usePlaylists(): PlaylistsContextValue {
  const value = useContext(PlaylistsContext);
  if (!value) throw new Error('usePlaylists must be used inside <PlaylistsProvider>');
  return value;
}
