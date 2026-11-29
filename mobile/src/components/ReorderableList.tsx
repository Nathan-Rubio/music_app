import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
// Gesture-handler's ScrollView coordinates with the drag handles, so grabbing a
// handle drags the row instead of scrolling the list.
import { GestureDetector, ScrollView, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { subtitleFor, type Track } from '../library';
import { colors } from '../theme';
import { Artwork } from './Artwork';

const ROW_HEIGHT = 64;
const SPRING = { damping: 20, stiffness: 220 };

type Positions = Record<string, number>;

/**
 * A list where songs can be dragged up and down by their ≡ handle.
 * Calls `onReorder` with the new order of IDs when a drag ends.
 *
 * Every row is absolutely positioned at `index * ROW_HEIGHT`. While a row is
 * dragged it follows the finger, and the rows it passes slide out of the way.
 * All of this runs on the UI thread, so it stays smooth.
 */
export function ReorderableList({
  tracks,
  onReorder,
}: {
  tracks: Track[];
  onReorder: (orderedIds: string[]) => void;
}) {
  const positions = useSharedValue<Positions>(toPositions(tracks));

  useEffect(() => {
    positions.value = toPositions(tracks);
  }, [tracks, positions]);

  const commit = (finalPositions: Positions) => {
    const ordered = Object.keys(finalPositions).sort((a, b) => finalPositions[a] - finalPositions[b]);
    onReorder(ordered);
  };

  return (
    <ScrollView contentContainerStyle={{ height: tracks.length * ROW_HEIGHT + 24 }}>
      {tracks.map((track) => (
        <DraggableRow
          key={track.id}
          track={track}
          count={tracks.length}
          positions={positions}
          onDrop={commit}
        />
      ))}
    </ScrollView>
  );
}

function DraggableRow({
  track,
  count,
  positions,
  onDrop,
}: {
  track: Track;
  count: number;
  positions: SharedValue<Positions>;
  onDrop: (positions: Positions) => void;
}) {
  const id = track.id;
  const top = useSharedValue((positions.value[id] ?? 0) * ROW_HEIGHT);
  const startTop = useSharedValue(0);
  const dragging = useSharedValue(false);

  // When another row moves this one to a new slot, slide there.
  useAnimatedReaction(
    () => positions.value[id],
    (index, previous) => {
      if (index !== undefined && index !== previous && !dragging.value) {
        top.value = withSpring(index * ROW_HEIGHT, SPRING);
      }
    },
  );

  const pan = usePanGesture({
    minDistance: 0,
    onActivate: () => {
      'worklet';
      dragging.value = true;
      startTop.value = top.value;
    },
    onUpdate: (e) => {
      'worklet';
      const maxTop = (count - 1) * ROW_HEIGHT;
      top.value = Math.min(Math.max(startTop.value + e.translationY, 0), maxTop);
      const from = positions.value[id];
      const to = Math.min(Math.max(Math.round(top.value / ROW_HEIGHT), 0), count - 1);
      if (from !== undefined && to !== from) {
        positions.value = move(positions.value, from, to);
      }
    },
    onFinalize: () => {
      'worklet';
      if (!dragging.value) return;
      dragging.value = false;
      top.value = withSpring((positions.value[id] ?? 0) * ROW_HEIGHT, SPRING);
      scheduleOnRN(onDrop, positions.value);
    },
  });

  const style = useAnimatedStyle(() => ({
    top: top.value,
    zIndex: dragging.value ? 10 : 0,
    elevation: withTiming(dragging.value ? 8 : 0, { duration: 120 }),
    backgroundColor: dragging.value ? colors.surfaceRaised : colors.background,
    transform: [{ scale: withTiming(dragging.value ? 1.02 : 1, { duration: 120 }) }],
  }));

  return (
    <Animated.View style={[styles.row, style]}>
      <Artwork uri={track.uri} size={44} />
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          {track.title}
        </Text>
        <Text style={styles.subtitle} numberOfLines={1}>
          {subtitleFor(track)}
        </Text>
      </View>
      <GestureDetector gesture={pan}>
        <View style={styles.handle} hitSlop={8}>
          <Text style={styles.handleText}>≡</Text>
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

function toPositions(tracks: Track[]): Positions {
  const result: Positions = {};
  tracks.forEach((t, i) => {
    result[t.id] = i;
  });
  return result;
}

/** Moves the item at index `from` to index `to`, shifting the ones in between. */
function move(positions: Positions, from: number, to: number): Positions {
  'worklet';
  const result: Positions = {};
  for (const key in positions) {
    const p = positions[key];
    if (p === from) result[key] = to;
    else if (from < to && p > from && p <= to) result[key] = p - 1;
    else if (from > to && p >= to && p < from) result[key] = p + 1;
    else result[key] = p;
  }
  return result;
}

const styles = StyleSheet.create({
  row: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    gap: 12,
  },
  text: { flex: 1 },
  title: { color: colors.text, fontSize: 15 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 2 },
  handle: { width: 56, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  handleText: { color: colors.text, fontSize: 26 },
});
