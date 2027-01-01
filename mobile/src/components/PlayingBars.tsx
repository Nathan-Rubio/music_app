import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAudioPlaylistStatus } from 'expo-audio';
import Animated, {
  cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import { usePlayer } from '../player/PlayerContext';
import { gradients } from '../theme';

const BARS = [
  { low: 0.35, high: 0.9, duration: 420 },
  { low: 0.5, high: 1, duration: 330 },
  { low: 0.25, high: 0.75, duration: 510 },
];
const HEIGHT = 20;

/** Small moving bars over the current song's cover. They rest while paused. */
export function PlayingBars() {
  const { playlist } = usePlayer();
  const { playing } = useAudioPlaylistStatus(playlist);
  return (
    <View style={styles.overlay} pointerEvents="none">
      {BARS.map((bar) => (
        <Bar key={bar.duration} {...bar} playing={playing} />
      ))}
    </View>
  );
}

function Bar({ low, high, duration, playing }: (typeof BARS)[number] & { playing: boolean }) {
  const level = useSharedValue(low);
  useEffect(() => {
    level.value = playing
      ? withRepeat(withTiming(high, { duration }), -1, true)
      : withTiming(0.25, { duration: 200 });
    return () => cancelAnimation(level);
  }, [playing, low, high, duration, level]);
  const style = useAnimatedStyle(() => ({ height: HEIGHT * level.value }));
  return <Animated.View style={[styles.bar, style]} />;
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(19,19,19,0.62)',
  },
  bar: { width: 4, borderRadius: 2, backgroundImage: gradients.vertical },
});
