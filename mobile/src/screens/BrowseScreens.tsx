import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { usePlayer } from '../player/PlayerContext';
import { usePlaylists } from '../playlists';
import { groupAlbums, groupArtists } from '../browse';
import { Artwork } from '../components/Artwork';
import { ROW_HEIGHT, TrackRow } from '../components/TrackRow';
import { useTrackMenu } from '../components/TrackMenu';
import { ListHeader } from './shared';
import { colors } from '../theme';
import type { Track } from '../library';

/** Which album or artist is open: the `key` from `groupAlbums` / `groupArtists`. */
export type OpenCollection = { kind: 'album' | 'artist'; key: string };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function useAlbums() {
  const { tracks } = usePlayer();
  return useMemo(() => groupAlbums(tracks), [tracks]);
}

export function useArtists() {
  const { tracks } = usePlayer();
  return useMemo(() => groupArtists(tracks), [tracks]);
}

/** Album covers in a two-column grid. */
export function AlbumsScreen({ onOpen }: { onOpen: (c: OpenCollection) => void }) {
  const albums = useAlbums();
  const { width } = useWindowDimensions();
  const cover = Math.floor((width - 16 * 3) / 2);

  return (
    <FlatList
      data={albums}
      keyExtractor={(a) => a.key}
      numColumns={2}
      columnWrapperStyle={styles.gridRow}
      contentContainerStyle={styles.grid}
      initialNumToRender={8}
      windowSize={7}
      ListHeaderComponent={<Text style={styles.caption}>{plural(albums.length, 'album')}</Text>}
      ListEmptyComponent={<Text style={styles.body}>No albums yet. Songs need an album tag to show here.</Text>}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => onOpen({ kind: 'album', key: item.key })}
          style={({ pressed }) => [{ width: cover }, pressed && { opacity: 0.7 }]}
        >
          <Artwork uri={item.songs[0].uri} size={cover} radius={10} />
          <Text style={styles.albumName} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.albumArtist} numberOfLines={1}>
            {item.artist}
          </Text>
        </Pressable>
      )}
    />
  );
}

export const ARTIST_ROW_HEIGHT = 68;

/** Every artist, with how many songs and albums they have. */
export function ArtistsScreen({ onOpen }: { onOpen: (c: OpenCollection) => void }) {
  const artists = useArtists();

  return (
    <FlatList
      data={artists}
      keyExtractor={(a) => a.key}
      getItemLayout={(_, index) => ({ length: ARTIST_ROW_HEIGHT, offset: ARTIST_ROW_HEIGHT * index, index })}
      initialNumToRender={15}
      windowSize={9}
      ListHeaderComponent={
        <Text style={[styles.caption, { paddingHorizontal: 16 }]}>{plural(artists.length, 'artist')}</Text>
      }
      renderItem={({ item }) => (
        <Pressable
          onPress={() => onOpen({ kind: 'artist', key: item.key })}
          style={({ pressed }) => [styles.artistRow, pressed && { backgroundColor: colors.surface }]}
        >
          <Artwork uri={item.songs[0].uri} size={48} radius={24} />
          <View style={{ flex: 1 }}>
            <Text style={styles.artistName} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={styles.artistInfo} numberOfLines={1}>
              {plural(item.songs.length, 'song')}
              {item.albumCount > 0 ? `  ·  ${plural(item.albumCount, 'album')}` : ''}
            </Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      )}
    />
  );
}

/** One album or artist: its songs, with Play and Shuffle. */
export function CollectionScreen({ open, onBack }: { open: OpenCollection; onBack: () => void }) {
  const albums = useAlbums();
  const artists = useArtists();
  const { currentTrack, playFrom, shufflePlay } = usePlayer();
  const { isFavorite } = usePlaylists();
  const menu = useTrackMenu();

  const found =
    open.kind === 'album'
      ? albums.find((a) => a.key === open.key)
      : artists.find((a) => a.key === open.key);

  if (!found) {
    return (
      <View style={{ flex: 1 }}>
        <BackTitle title="" onBack={onBack} />
        <Text style={styles.body}>
          {open.kind === 'album' ? 'This album' : 'This artist'} is no longer on your phone.
        </Text>
      </View>
    );
  }

  const songs: Track[] = found.songs;
  const isAlbum = open.kind === 'album';
  const caption = isAlbum
    ? `${'artist' in found ? found.artist : ''}  ·  ${plural(songs.length, 'song')}`
    : `${plural(songs.length, 'song')}${'albumCount' in found && found.albumCount > 0 ? `  ·  ${plural(found.albumCount, 'album')}` : ''}`;

  return (
    <View style={{ flex: 1 }}>
      <BackTitle title={found.name} onBack={onBack} />
      <FlatList
        data={songs}
        keyExtractor={(t) => t.id}
        getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        ListHeaderComponent={
          <>
            {isAlbum && (
              <View style={styles.bigCover}>
                <Artwork uri={songs[0].uri} size={180} radius={12} />
              </View>
            )}
            <ListHeader
              caption={caption}
              actions={[
                { label: '▶  Play', onPress: () => playFrom(songs, 0, open.key, found.name) },
                { label: 'Shuffle', onPress: () => shufflePlay(songs, open.key, found.name) },
              ]}
            />
          </>
        }
        renderItem={({ item, index }) => (
          <TrackRow
            track={item}
            active={item.id === currentTrack?.id}
            favorite={isFavorite(item.id)}
            onPress={() => playFrom(songs, index, open.key, found.name)}
            onMore={() => menu.open(item)}
          />
        )}
      />
      {menu.element}
    </View>
  );
}

function BackTitle({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.titleRow}>
      <Pressable onPress={onBack} hitSlop={12} style={styles.back}>
        <Text style={styles.backText}>‹</Text>
      </Pressable>
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { paddingHorizontal: 16, paddingBottom: 16 },
  gridRow: { gap: 16, marginBottom: 18 },
  caption: { color: colors.muted, fontSize: 13, paddingBottom: 12, paddingHorizontal: 0 },
  body: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 22, padding: 32 },
  albumName: { color: colors.text, fontSize: 14, fontWeight: '600', marginTop: 8 },
  albumArtist: { color: colors.muted, fontSize: 13, marginTop: 2 },
  artistRow: { height: ARTIST_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  artistName: { color: colors.text, fontSize: 16 },
  artistInfo: { color: colors.muted, fontSize: 13, marginTop: 2 },
  chevron: { color: colors.muted, fontSize: 24 },
  bigCover: { alignItems: 'center', paddingTop: 4, paddingBottom: 16 },
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 8, gap: 4 },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  backText: { color: colors.text, fontSize: 34, marginTop: -4 },
  title: { flex: 1, color: colors.text, fontSize: 22, fontWeight: '700' },
});
