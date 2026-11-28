import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePlaylists } from '../playlists';
import { usePlayer } from '../player/PlayerContext';
import { ROW_HEIGHT, TrackRow } from '../components/TrackRow';
import { toast, useTrackMenu } from '../components/TrackMenu';
import { ListHeader } from './shared';
import { colors } from '../theme';
import type { Track } from '../library';

/** The songs in one playlist, with Play / Shuffle buttons. */
export function PlaylistDetailScreen({ playlistId, onBack }: { playlistId: number; onBack: () => void }) {
  const { playlists, removeTrack } = usePlaylists();
  const { tracks, currentTrack, playFrom, shufflePlay } = usePlayer();
  const menu = useTrackMenu();
  const playlist = playlists.find((p) => p.id === playlistId);

  // Playlist order; songs whose files were deleted from the phone are skipped.
  const songs = useMemo(() => {
    if (!playlist) return [];
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return playlist.trackIds.map((id) => byId.get(id)).filter((t): t is Track => t != null);
  }, [playlist, tracks]);

  if (!playlist) {
    return (
      <View style={styles.center}>
        <Text style={styles.body}>This playlist no longer exists.</Text>
      </View>
    );
  }

  const key = `playlist:${playlist.id}`;

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.titleRow}>
        <Pressable onPress={onBack} hitSlop={12} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {playlist.name}
        </Text>
      </View>
      <FlatList
        data={songs}
        keyExtractor={(t) => t.id}
        getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        ListHeaderComponent={
          songs.length > 0 ? (
            <ListHeader
              caption={`${songs.length} ${songs.length === 1 ? 'song' : 'songs'}`}
              actions={[
                { label: '▶  Play', onPress: () => playFrom(songs, 0, key, playlist.name) },
                { label: 'Shuffle', onPress: () => shufflePlay(songs, key, playlist.name) },
              ]}
            />
          ) : undefined
        }
        ListEmptyComponent={
          <Text style={styles.body}>
            This playlist is empty. Go to Songs, tap ⋮ next to a song and choose "Add to playlist".
          </Text>
        }
        renderItem={({ item, index }) => (
          <TrackRow
            track={item}
            active={item.id === currentTrack?.id}
            onPress={() => playFrom(songs, index, key, playlist.name)}
            onMore={() =>
              menu.open(item, [
                {
                  label: 'Remove from this playlist',
                  destructive: true,
                  onPress: async () => {
                    await removeTrack(playlist.id, item.id);
                    toast(`Removed from ${playlist.name}`);
                  },
                },
              ])
            }
          />
        )}
      />
      {menu.element}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  body: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 22, padding: 32 },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 8, gap: 4 },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  backText: { color: colors.text, fontSize: 34, marginTop: -4 },
  title: { flex: 1, color: colors.text, fontSize: 22, fontWeight: '700' },
});
