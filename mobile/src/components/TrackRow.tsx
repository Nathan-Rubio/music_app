import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatTime, subtitleFor, type Track } from '../library';
import { colors } from '../theme';
import { Artwork } from './Artwork';
import { PlayingBars } from './PlayingBars';

type Props = {
  track: Track;
  active: boolean;
  favorite: boolean;
  onPress: () => void;
  onMore: () => void;
};

export const ROW_HEIGHT = 64;

/** One song in a list: cover, title, artist, length, and a "⋯" menu button. */
export const TrackRow = memo(function TrackRow({ track, active, favorite, onPress, onMore }: Props) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onMore}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}
    >
      <View>
        <Artwork uri={track.uri} size={44} />
        {active && <PlayingBars />}
      </View>
      <View style={styles.text}>
        <View style={styles.titleLine}>
          <Text style={[styles.title, active && { color: colors.accent }]} numberOfLines={1}>
            {track.title}
          </Text>
          {favorite && <Text style={styles.heart}>♥</Text>}
        </View>
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitleFor(track)}
          {track.durationMs != null ? `  ·  ${formatTime(track.durationMs / 1000)}` : ''}
        </Text>
      </View>
      <Pressable onPress={onMore} hitSlop={12} style={styles.more}>
        <Text style={styles.moreText}>⋮</Text>
      </Pressable>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    gap: 12,
  },
  text: { flex: 1 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { flexShrink: 1, color: colors.text, fontSize: 15 },
  heart: { color: colors.accent, fontSize: 13 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 2 },
  more: { width: 44, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  moreText: { color: colors.muted, fontSize: 20 },
});
