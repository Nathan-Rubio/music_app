import { useEffect } from 'react';
import { Image } from 'expo-image';
import Animated, {
  cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';

const RING = require('../../assets/ring.png');

/** The ring of bars from the app icon. */
export function Ring({ size, dimmed = false }: { size: number; dimmed?: boolean }) {
  return <Image source={RING} style={{ width: size, height: size, opacity: dimmed ? 0.35 : 1 }} />;
}

/** The ring, breathing slowly while `active`. Used while music plays or songs load. */
export function PulsingRing({ size, active }: { size: number; active: boolean }) {
  const pulse = useSharedValue(0);

  useEffect(() => {
    const ease = Easing.inOut(Easing.sin);
    pulse.value = active
      ? withRepeat(
          withSequence(withTiming(1, { duration: 1100, easing: ease }), withTiming(0, { duration: 1100, easing: ease })),
          -1,
        )
      : withTiming(0, { duration: 300 });
    return () => cancelAnimation(pulse);
  }, [active, pulse]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.75 + pulse.value * 0.25,
    transform: [{ scale: 0.94 + pulse.value * 0.06 }],
  }));

  return (
    <Animated.View style={style} pointerEvents="none">
      <Ring size={size} />
    </Animated.View>
  );
}
