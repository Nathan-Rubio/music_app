import { useEffect, useRef, useState } from 'react';
import {
  Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View,
} from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Slider from '@react-native-community/slider';
import { EFFECT_PRESETS, NO_EFFECTS, effectsToPad, padToEffects, sameSound, type Effects } from '../effects';
import { colors, gradients } from '../theme';
import { EqualizerPane } from './EqualizerPane';

const PAD_HEIGHT = 220;
const DOUBLE_TAP_MS = 320;

/** Drag the pad for speed and reverb, plus bass, pitch and presets. The equalizer is on a second tab. */
export function EffectsSheet({
  visible,
  effects,
  onChange,
  onClose,
}: {
  visible: boolean;
  effects: Effects;
  onChange: (effects: Effects) => void;
  onClose: () => void;
}) {
  const [pane, setPane] = useState<'effects' | 'equalizer'>('effects');
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* Gestures inside a Modal need their own root. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.tabs}>
              {(['effects', 'equalizer'] as const).map((name) => (
                <Pressable key={name} onPress={() => setPane(name)} hitSlop={8} accessibilityRole="tab">
                  <Text style={[styles.title, pane !== name && { color: colors.muted }]}>
                    {name === 'effects' ? 'Effects' : 'Equalizer'}
                  </Text>
                  <View style={[styles.tabLine, pane === name && styles.tabLineActive]} />
                </Pressable>
              ))}
            </View>
            <Pressable onPress={onClose} hitSlop={12}>
              <Text style={styles.done}>Done</Text>
            </Pressable>
          </View>

          {pane === 'equalizer' ? <EqualizerPane /> : <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flexGrow: 0 }}
              contentContainerStyle={styles.presets}
            >
              {EFFECT_PRESETS.map((preset) => {
                const active = sameSound(preset.effects, effects);
                return (
                  <Pressable
                    key={preset.label}
                    onPress={() => onChange(preset.effects)}
                    style={[styles.preset, active && styles.presetActive]}
                  >
                    <Text style={[styles.presetText, active && { color: colors.background }]}>{preset.label}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.values}>
              <Text style={styles.value}>Speed {effects.speed.toFixed(2)}×</Text>
              <Text style={styles.value}>Reverb {Math.round(effects.reverb * 100)}%</Text>
            </View>
            <EffectsPad effects={effects} onChange={onChange} />
            <Text style={styles.hint}>Drag sideways for speed, up for reverb. Double-tap to reset.</Text>

            <View style={styles.row}>
              <Text style={styles.label}>Bass</Text>
              <Slider
                style={styles.slider}
                minimumValue={0}
                maximumValue={1}
                step={0.05}
                value={effects.bass}
                onValueChange={(bass) => onChange({ ...effects, bass: Math.round(bass * 100) / 100 })}
                minimumTrackTintColor={colors.accent}
                maximumTrackTintColor={colors.border}
                thumbTintColor={colors.accent}
              />
              <Text style={styles.percent}>{Math.round(effects.bass * 100)}%</Text>
            </View>

            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Pitch follows speed</Text>
                <Text style={styles.hint}>Slower sounds deeper, faster sounds higher</Text>
              </View>
              <Switch
                value={effects.pitchFollowsSpeed}
                onValueChange={(pitchFollowsSpeed) => onChange({ ...effects, pitchFollowsSpeed })}
                trackColor={{ false: colors.border, true: colors.accent }}
                thumbColor={colors.text}
              />
            </View>
          </>}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

/**
 * The handle follows the finger on the UI thread, so it stays smooth even when
 * the rest of the app is busy.
 */
function EffectsPad({ effects, onChange }: { effects: Effects; onChange: (effects: Effects) => void }) {
  const [width, setWidth] = useState(0);
  const { x, y } = effectsToPad(effects);
  const left = useSharedValue(0);
  const top = useSharedValue(0);
  const dragging = useSharedValue(false);
  const lastTap = useSharedValue(0);
  const placed = useRef(false);

  // The handle's centre stays far enough from the edges to always be fully visible.
  const spanX = Math.max(width - EDGE * 2, 1);
  const spanY = PAD_HEIGHT - EDGE * 2;

  // Presets, reset, and settling on the exact value after a drag.
  const settle = () => {
    const toLeft = EDGE + x * spanX;
    const toTop = EDGE + (1 - y) * spanY;
    left.value = placed.current ? withTiming(toLeft, { duration: 160 }) : toLeft;
    top.value = placed.current ? withTiming(toTop, { duration: 160 }) : toTop;
    placed.current = true;
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const settleNow = () => settleRef.current();
  useEffect(() => {
    if (width > 0 && !dragging.value) settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y, width]);

  const change = (px: number, py: number) => onChange({ ...effects, ...padToEffects(px, py) });
  const reset = () => onChange({ ...NO_EFFECTS, pitchFollowsSpeed: effects.pitchFollowsSpeed });

  const follow = (fx: number, fy: number) => {
    'worklet';
    left.value = Math.min(Math.max(fx, EDGE), EDGE + spanX);
    top.value = Math.min(Math.max(fy, EDGE), EDGE + spanY);
    scheduleOnRN(change, (left.value - EDGE) / spanX, 1 - (top.value - EDGE) / spanY);
  };

  const drag = usePanGesture({
    minDistance: 0,
    maxPointers: 1,
    onBegin: (e) => {
      'worklet';
      const now = Date.now();
      if (now - lastTap.value < DOUBLE_TAP_MS) {
        // Not dragging, so a small wobble of the finger doesn't undo the reset.
        lastTap.value = 0;
        scheduleOnRN(reset);
        return;
      }
      lastTap.value = now;
      dragging.value = true;
      follow(e.x, e.y);
    },
    onUpdate: (e) => {
      'worklet';
      if (dragging.value) follow(e.x, e.y);
    },
    onFinalize: () => {
      'worklet';
      if (!dragging.value) return;
      dragging.value = false;
      scheduleOnRN(settleNow);
    },
  });

  const handleStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: left.value - HANDLE / 2 },
      { translateY: top.value - HANDLE / 2 },
      { scale: withTiming(dragging.value ? 1.15 : 1, { duration: 120 }) },
    ],
  }));

  return (
    <GestureDetector gesture={drag}>
      <View
        style={styles.pad}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessibilityLabel="Speed and reverb pad"
      >
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <View style={styles.middle} />
          <Text style={[styles.corner, { left: 12, bottom: 10 }]}>Slower</Text>
          <Text style={[styles.corner, { right: 12, bottom: 10 }]}>Faster</Text>
          <Text style={[styles.corner, { left: 12, top: 10 }]}>More reverb</Text>
          {width > 0 ? (
            <Animated.View style={[styles.handle, handleStyle]}>
              <View style={styles.handleDot} />
            </Animated.View>
          ) : null}
        </View>
      </View>
    </GestureDetector>
  );
}

const HANDLE = 40;
/** How close the handle's centre can get to the pad's edges. */
const EDGE = 28;

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 20,
    paddingBottom: 48,
    gap: 14,
    // The height of the taller tab, so the sheet doesn't jump when switching.
    minHeight: 552,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tabs: { flexDirection: 'row', gap: 20 },
  tabLine: { height: 3, borderRadius: 2, marginTop: 5 },
  tabLineActive: { backgroundImage: gradients.horizontal },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  done: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  presets: { gap: 8 },
  preset: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  presetActive: { backgroundImage: gradients.horizontal, borderColor: colors.accent },
  presetText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  values: { flexDirection: 'row', justifyContent: 'space-between' },
  value: { color: colors.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pad: {
    height: PAD_HEIGHT,
    borderRadius: 16,
    backgroundColor: colors.surfaceRaised,
    overflow: 'hidden',
  },
  middle: { position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, backgroundColor: colors.border },
  corner: { position: 'absolute', color: colors.muted, fontSize: 12 },
  // An orange circle with a pale rim and a small dark dot, like the middle of the app icon.
  handle: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: HANDLE,
    height: HANDLE,
    borderRadius: HANDLE / 2,
    backgroundColor: colors.accent,
    borderWidth: 3,
    borderColor: colors.accentLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.background },
  hint: { color: colors.muted, fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { color: colors.text, fontSize: 15, fontWeight: '600' },
  slider: { flex: 1, height: 40 },
  percent: { color: colors.muted, fontSize: 13, width: 42, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
