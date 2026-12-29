import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { usePlayer } from '../player/PlayerContext';
import { usePlaylists } from '../playlists';
import { ROW_HEIGHT, TrackRow } from '../components/TrackRow';
import { useTrackMenu } from '../components/TrackMenu';
import { PulsingRing } from '../components/Ring';
import { ListHeader, PillButton } from './shared';
import { colors } from '../theme';
import type { Track } from '../library';
import { SONG_SORT_LABEL, sortSongs, type SongSort } from '../browse';
import { getSetting, setSetting } from '../db';
import { OptionsSheet } from '../components/Sheet';

const KEY = 'all';
const LABEL = 'All songs';
const SORT_SETTING = 'songSort';

export function SongsScreen() {
  const { tracks, scanning, scanError, rescan, currentTrack, playFrom, shufflePlay } = usePlayer();
  const { isFavorite } = usePlaylists();
  const menu = useTrackMenu();
  const [query, setQuery] = useState('');
  // Filtering a big library on every keystroke can lag; this lets typing stay smooth.
  const deferredQuery = useDeferredValue(query);
  const [sort, setSort] = useState<SongSort>('title');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  // Remember the chosen order between app starts.
  useEffect(() => {
    getSetting(SORT_SETTING)
      .then((saved) => {
        if (saved && saved in SONG_SORT_LABEL) setSort(saved as SongSort);
      })
      .catch(() => {});
  }, []);
  const chooseSort = (next: SongSort) => {
    setSort(next);
    setSetting(SORT_SETTING, next).catch(() => {});
  };

  // The library in the chosen order; playing follows this order too.
  const sorted = useMemo(() => sortSongs(tracks, sort), [tracks, sort]);

  const results = useMemo(() => {
    const q = normalize(deferredQuery.trim());
    if (!q) return sorted;
    return sorted.filter((t) => normalize(t.title).includes(q));
  }, [sorted, deferredQuery]);

  // Tapping a song plays the whole library from that song, even from search results,
  // so music keeps going after it.
  const indexInLibrary = useMemo(() => new Map(sorted.map((t, i) => [t.id, i])), [sorted]);

  const renderItem = useCallback(
    ({ item }: { item: Track }) => (
      <TrackRow
        track={item}
        active={item.id === currentTrack?.id}
        favorite={isFavorite(item.id)}
        onPress={() => playFrom(sorted, indexInLibrary.get(item.id) ?? 0, KEY, LABEL)}
        onMore={() => menu.open(item)}
      />
    ),
    // menu.open only calls state setters, so a stale copy is fine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sorted, indexInLibrary, currentTrack?.id, playFrom, isFavorite],
  );

  if (scanError) {
    return (
      <View style={styles.center}>
        <Text style={styles.body}>Couldn't scan your music: {scanError}</Text>
        <PillButton label="Try again" onPress={rescan} />
      </View>
    );
  }

  if (scanning && tracks.length === 0) {
    return (
      <View style={styles.center}>
        <PulsingRing size={120} active />
        <Text style={styles.loading}>Finding your music…</Text>
      </View>
    );
  }

  if (tracks.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.body}>
          No songs found. Copy some music files (MP3, M4A, FLAC, OGG…) into your phone's Music or Download
          folder, then tap Rescan.
        </Text>
        <PillButton label="Rescan" onPress={rescan} />
      </View>
    );
  }

  const searching = deferredQuery.trim().length > 0;

  return (
    <>
      <View style={styles.searchBox}>
        <Text style={styles.searchIcon}>⌕</Text>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search songs"
          placeholderTextColor={colors.muted}
          style={styles.searchInput}
          returnKeyType="search"
          autoCorrect={false}
        />
        {query.length > 0 && (
          <Pressable onPress={() => setQuery('')} hitSlop={10}>
            <Text style={styles.clear}>✕</Text>
          </Pressable>
        )}
      </View>
      <FlatList
        data={results}
        keyExtractor={(t) => t.id}
        renderItem={renderItem}
        getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        initialNumToRender={15}
        windowSize={9}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onRefresh={searching ? undefined : rescan}
        refreshing={scanning}
        ListHeaderComponent={
          searching ? (
            <Text style={styles.caption}>
              {results.length} {results.length === 1 ? 'result' : 'results'}
            </Text>
          ) : (
            <ListHeader
              caption={`${tracks.length} songs · pull down to rescan`}
              trailing={{ label: `Sort: ${SONG_SORT_LABEL[sort]} ▾`, onPress: () => setSortMenuOpen(true) }}
              actions={[
                { label: '▶  Play', onPress: () => playFrom(sorted, 0, KEY, LABEL) },
                { label: 'Shuffle', onPress: () => shufflePlay(sorted, KEY, LABEL) },
              ]}
            />
          )
        }
        ListEmptyComponent={searching ? <Text style={styles.body}>No songs match "{query.trim()}".</Text> : undefined}
      />
      <OptionsSheet
        visible={sortMenuOpen}
        title="Sort songs by"
        onClose={() => setSortMenuOpen(false)}
        options={(Object.keys(SONG_SORT_LABEL) as SongSort[]).map((key) => ({
          label: `${key === sort ? '✓  ' : '     '}${SONG_SORT_LABEL[key]}`,
          onPress: () => chooseSort(key),
        }))}
      />
      {menu.element}
    </>
  );
}

/** Lowercase and strip accents, so "cafe" finds "Café". */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  body: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 22, padding: 32 },
  loading: { color: colors.muted, fontSize: 15 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  searchIcon: { color: colors.muted, fontSize: 18 },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, paddingVertical: 10 },
  clear: { color: colors.muted, fontSize: 16, paddingHorizontal: 4 },
  caption: { color: colors.muted, fontSize: 13, paddingHorizontal: 16, paddingBottom: 8 },
});
