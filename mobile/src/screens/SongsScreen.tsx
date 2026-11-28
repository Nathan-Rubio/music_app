import { useCallback } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { usePlayer } from '../player/PlayerContext';
import { ROW_HEIGHT, TrackRow } from '../components/TrackRow';
import { useTrackMenu } from '../components/TrackMenu';
import { ListHeader, PillButton } from './shared';
import { colors } from '../theme';

const KEY = 'all';
const LABEL = 'All songs';

export function SongsScreen() {
  const { tracks, scanning, scanError, rescan, currentTrack, playFrom, shufflePlay } = usePlayer();
  const menu = useTrackMenu();

  const renderItem = useCallback(
    ({ item, index }: { item: (typeof tracks)[number]; index: number }) => (
      <TrackRow
        track={item}
        active={item.id === currentTrack?.id}
        onPress={() => playFrom(tracks, index, KEY, LABEL)}
        onMore={() => menu.open(item)}
      />
    ),
    // menu.open is recreated each render but only reads state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tracks, currentTrack?.id, playFrom],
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
        <ActivityIndicator color={colors.accent} />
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

  return (
    <>
      <FlatList
        data={tracks}
        keyExtractor={(t) => t.id}
        renderItem={renderItem}
        getItemLayout={(_, index) => ({ length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index })}
        initialNumToRender={15}
        windowSize={9}
        onRefresh={rescan}
        refreshing={scanning}
        ListHeaderComponent={
          <ListHeader
            caption={`${tracks.length} songs · pull down to rescan`}
            actions={[
              { label: '▶  Play', onPress: () => playFrom(tracks, 0, KEY, LABEL) },
              { label: 'Shuffle', onPress: () => shufflePlay(tracks, KEY, LABEL) },
            ]}
          />
        }
      />
      {menu.element}
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  body: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 22 },
});
