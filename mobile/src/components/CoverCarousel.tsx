import { useEffect, useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import type { Track } from '../library';
import type { RepeatMode } from '../player/PlayerContext';
import { Artwork } from './Artwork';
import { neighbours } from '../queue';

/** Drag further than this share of the screen (or flick faster than FLICK_VELOCITY) to change song. */
const SWITCH_SHARE = 0.25;
const FLICK_VELOCITY = 800;
/** How much the cover follows the finger when there is no song on that side. */
const EDGE_RESISTANCE = 0.25;

/**
 * The cover in the full-screen player. Drag it to the left to go to the next
 * song, or to the right to go back to the previous one, like flipping through a
 * row of covers: the neighbouring covers wait just off screen on either side.
 * The ⏮ ⏭ buttons below keep working as before.
 */
export function CoverCarousel({
  queue,
  current,
  repeat,
  size,
  onNext,
  onPrevious,
}: {
  queue: Track[];
  current: Track | null;
  repeat: RepeatMode;
  size: number;
  onNext: () => void;
  onPrevious: () => void;
}) {
  const { width } = useWindowDimensions();
  const { previous, next } = neighbours(queue, current, repeat);
  const translateX = useSharedValue(0);
  const hasNext = useSharedValue(next != null);
  const hasPrevious = useSharedValue(previous != null);
  useEffect(() => {
    hasNext.value = next != null;
    hasPrevious.value = previous != null;
  }, [next, previous, hasNext, hasPrevious]);

  // Once the song changes, the cover that slid in is now the current one: recentre.
  const currentId = current?.id ?? null;
  const currentIdRef = useRef(currentId);
  useEffect(() => {
    currentIdRef.current = currentId;
    translateX.value = 0;
  }, [currentId, translateX]);

  /** Runs on the JS thread after the cover has slid away. */
  const go = (direction: 'next' | 'previous') => {
    const before = currentIdRef.current;
    if (direction === 'next') onNext();
    else onPrevious();
    // If the player didn't move (end of the queue, an error), slide back.
    setTimeout(() => {
      if (currentIdRef.current === before) translateX.value = withSpring(0, { damping: 20, stiffness: 220 });
    }, 800);
  };

  const swipe = usePanGesture({
    activeOffsetX: [-14, 14], // start after moving 14pt sideways…
    failOffsetY: [-20, 20], // …and leave vertical drags to the swipe-down-to-close gesture
    onUpdate: (e) => {
      'worklet';
      const goingNext = e.translationX < 0;
      const allowed = goingNext ? hasNext.value : hasPrevious.value;
      translateX.value = allowed ? e.translationX : e.translationX * EDGE_RESISTANCE;
    },
    onDeactivate: (e) => {
      'worklet';
      const goingNext = e.translationX < 0;
      const far = Math.abs(e.translationX) > width * SWITCH_SHARE;
      const flick = Math.abs(e.velocityX) > FLICK_VELOCITY && Math.sign(e.velocityX) === Math.sign(e.translationX);
      const allowed = goingNext ? hasNext.value : hasPrevious.value;
      if (allowed && (far || flick)) {
        translateX.value = withTiming(goingNext ? -width : width, { duration: 180 }, (finished) => {
          if (finished) scheduleOnRN(go, goingNext ? 'next' : 'previous');
        });
      } else {
        translateX.value = withSpring(0, { damping: 20, stiffness: 220 });
      }
    },
  });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));

  // Keyed by song, so when the next song becomes current its cover isn't reloaded.
  const slides: { track: Track; offset: number; key: string }[] = [];
  if (previous) slides.push({ track: previous, offset: -width, key: previous.id });
  if (current) slides.push({ track: current, offset: 0, key: current.id });
  if (next) slides.push({ track: next, offset: width, key: next.id === previous?.id ? `${next.id}#next` : next.id });

  return (
    <GestureDetector gesture={swipe}>
      <View style={[styles.frame, { height: size }]}>
        <Animated.View style={[{ width: size, height: size }, rowStyle]}>
          {slides.length === 0 ? (
            <Artwork uri={undefined} size={size} radius={12} />
          ) : (
            slides.map((s) => (
              <View key={s.key} style={[styles.slide, { left: s.offset }]}>
                <Artwork uri={s.track.uri} size={size} radius={12} />
              </View>
            ))
          )}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  frame: { alignItems: 'center' },
  slide: { position: 'absolute', top: 0 },
});
