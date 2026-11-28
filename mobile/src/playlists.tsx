import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as db from './db';
import type { Playlist } from './db';

type PlaylistsContextValue = {
  playlists: Playlist[];
  create: (name: string) => Promise<number>;
  rename: (id: number, name: string) => Promise<void>;
  remove: (id: number) => Promise<void>;
  addTrack: (playlistId: number, trackId: string) => Promise<void>;
  removeTrack: (playlistId: number, trackId: string) => Promise<void>;
};

const PlaylistsContext = createContext<PlaylistsContextValue | null>(null);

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
  }, [reload]);

  const value = useMemo<PlaylistsContextValue>(
    () => ({
      playlists,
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
    }),
    [playlists, reload],
  );

  return <PlaylistsContext.Provider value={value}>{children}</PlaylistsContext.Provider>;
}

export function usePlaylists(): PlaylistsContextValue {
  const value = useContext(PlaylistsContext);
  if (!value) throw new Error('usePlaylists must be used inside <PlaylistsProvider>');
  return value;
}
