import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useAudioPlaylistStatus } from 'expo-audio';
import { subtitleFor } from '../library';
import { usePlayer } from '../player/PlayerContext';
import { colors, gradients } from '../theme';
import { Artwork } from './Artwork';

/** Swipe up further than this (or flick faster than OPEN_VELOCITY) to open the full player. */
const OPEN_DISTANCE = 40;
const OPEN_VELOCITY = 500;

/**
 * Bar at the bottom while a song is loaded. Tap it or swipe it up to open the
 * full-screen player. Only this bar and the full player subscribe to playback
 * progress, so the song lists don't re-render while music plays.
 */
export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const { playlist, currentTrack, togglePlay, next } = usePlayer();
  const status = useAudioPlaylistStatus(playlist);
  const lift = useSharedValue(0);

  const swipeUp = usePanGesture({
    activeOffsetY: [-12, 10000], // start only after moving 12pt up
    failOffsetX: [-24, 24], // give up if the finger moves sideways
    onUpdate: (e) => {
      'worklet';
      // Follow the finger a little, with resistance, as a hint that it opens.
      lift.value = Math.min(e.translationY, 0) * 0.35;
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY < -OPEN_DISTANCE || e.velocityY < -OPEN_VELOCITY) {
        scheduleOnRN(onOpen);
      }
      lift.value = withSpring(0, { damping: 18, stiffness: 240 });
    },
  });

  const liftStyle = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }] }));

  if (!currentTrack) return null;
  const progress = status.duration > 0 ? Math.min(status.currentTime / status.duration, 1) : 0;

  return (
    <GestureDetector gesture={swipeUp}>
      <Animated.View style={[styles.container, liftStyle]}>
        <View style={styles.grabber} />
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
        </View>
        <Pressable onPress={onOpen} style={styles.row}>
          <Artwork uri={currentTrack.uri} size={44} />
          <View style={styles.text}>
            <Text style={styles.title} numberOfLines={1}>
              {currentTrack.title}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitleFor(currentTrack)}
            </Text>
          </View>
          <Pressable onPress={togglePlay} hitSlop={10} style={styles.button}>
            <Text style={styles.buttonText}>{status.playing ? '❚❚' : '▶'}</Text>
          </Pressable>
          <Pressable onPress={next} hitSlop={10} style={styles.button}>
            <Text style={styles.buttonText}>⏭</Text>
          </Pressable>
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  grabber: {
    position: 'absolute',
    top: 5,
    alignSelf: 'center',
    width: 32,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.border,
    zIndex: 1,
  },
  progressTrack: { height: 2, backgroundColor: colors.border },
  progressFill: { height: 2, backgroundImage: gradients.horizontal },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, gap: 12 },
  text: { flex: 1 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 2 },
  button: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: colors.text, fontSize: 20 },
});
