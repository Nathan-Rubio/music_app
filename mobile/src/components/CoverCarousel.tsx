import { useEffect, useRef, useState } from 'react';
import { PixelRatio, StyleSheet, useWindowDimensions, View } from 'react-native';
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
  const width = PixelRatio.roundToNearestPixel(useWindowDimensions().width);
  const { previous, next } = neighbours(queue, current, repeat);

  // Covers sit in numbered places along an endless row, and changing song moves
  // the row by one place. A cover never changes place, so nothing has to be put
  // back in the middle afterwards (doing that made the cover flicker).
  const swiped = useRef<'next' | 'previous' | null>(null);
  const [spot, setSpot] = useState({ place: 0, id: current?.id, previousId: previous?.id, nextId: next?.id });
  let place = spot.place;
  if (current?.id !== spot.id) {
    const isNext = current != null && current.id === spot.nextId;
    const isPrevious = current != null && current.id === spot.previousId;
    // With two songs, the same one is on both sides: go by the swipe.
    if (isNext && !(isPrevious && swiped.current === 'previous')) place += 1;
    else if (isPrevious) place -= 1;
  }
  if (current?.id !== spot.id || previous?.id !== spot.previousId || next?.id !== spot.nextId) {
    setSpot({ place, id: current?.id, previousId: previous?.id, nextId: next?.id });
  }

  const translateX = useSharedValue(0);
  const base = useSharedValue(0);
  /** True from the end of a swipe until the player has changed song. */
  const waiting = useSharedValue(false);
  const hasNext = useSharedValue(next != null);
  const hasPrevious = useSharedValue(previous != null);
  useEffect(() => {
    hasNext.value = next != null;
    hasPrevious.value = previous != null;
  }, [next, previous, hasNext, hasPrevious]);

  // After a swipe the row is already there; after a button or the end of a song it slides over.
  const currentId = current?.id ?? null;
  const currentIdRef = useRef(currentId);
  useEffect(() => {
    currentIdRef.current = currentId;
    swiped.current = null;
    waiting.value = false;
    base.value = -place * width;
    translateX.value = withTiming(-place * width, { duration: 220 });
  }, [currentId, place, width, base, waiting, translateX]);

  /** Runs on the JS thread after the cover has slid away. */
  const go = (direction: 'next' | 'previous') => {
    const before = currentIdRef.current;
    swiped.current = direction;
    if (direction === 'next') onNext();
    else onPrevious();
    // If the player didn't move (end of the queue, an error), slide back.
    setTimeout(() => {
      if (currentIdRef.current !== before) return;
      swiped.current = null;
      waiting.value = false;
      translateX.value = withSpring(base.value, { damping: 20, stiffness: 220 });
    }, 800);
  };

  const swipe = usePanGesture({
    activeOffsetX: [-14, 14], // start after moving 14pt sideways…
    failOffsetY: [-20, 20], // …and leave vertical drags to the swipe-down-to-close gesture
    onUpdate: (e) => {
      'worklet';
      if (waiting.value) return;
      const goingNext = e.translationX < 0;
      const allowed = goingNext ? hasNext.value : hasPrevious.value;
      translateX.value = base.value + (allowed ? e.translationX : e.translationX * EDGE_RESISTANCE);
    },
    onDeactivate: (e) => {
      'worklet';
      if (waiting.value) return;
      const goingNext = e.translationX < 0;
      const far = Math.abs(e.translationX) > width * SWITCH_SHARE;
      const flick = Math.abs(e.velocityX) > FLICK_VELOCITY && Math.sign(e.velocityX) === Math.sign(e.translationX);
      const allowed = goingNext ? hasNext.value : hasPrevious.value;
      if (allowed && (far || flick)) {
        waiting.value = true;
        const target = base.value + (goingNext ? -width : width);
        translateX.value = withTiming(target, { duration: 180 }, (finished) => {
          if (finished) scheduleOnRN(go, goingNext ? 'next' : 'previous');
        });
      } else {
        translateX.value = withSpring(base.value, { damping: 20, stiffness: 220 });
      }
    },
  });

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));

  const slides: { track: Track; place: number }[] = [];
  if (previous) slides.push({ track: previous, place: place - 1 });
  if (current) slides.push({ track: current, place });
  if (next) slides.push({ track: next, place: place + 1 });

  return (
    <GestureDetector gesture={swipe}>
      <View style={[styles.frame, { height: size }]}>
        <Animated.View style={[{ width: size, height: size }, rowStyle]}>
          {slides.length === 0 ? (
            <Artwork uri={undefined} size={size} radius={12} />
          ) : (
            slides.map((s) => (
              <View key={`${s.place}:${s.track.id}`} style={[styles.slide, { left: s.place * width }]}>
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
