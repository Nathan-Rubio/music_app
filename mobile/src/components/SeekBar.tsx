import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { formatTime } from '../library';
import { colors } from '../theme';

type Props = {
  currentTime: number;
  duration: number;
  onSeek: (seconds: number) => void;
};

/**
 * Drag or tap to jump within the song. While dragging, the time label follows
 * your finger and the song only jumps when you let go.
 */
export function SeekBar({ currentTime, duration, onSeek }: Props) {
  const [dragValue, setDragValue] = useState<number | null>(null);
  const dragging = useRef(false);
  // After releasing, keep showing the target position until playback catches up,
  // so the thumb doesn't jump back for a moment.
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);

  useEffect(() => {
    if (pendingSeek != null && Math.abs(currentTime - pendingSeek) < 1.5) setPendingSeek(null);
  }, [currentTime, pendingSeek]);

  useEffect(() => {
    if (pendingSeek == null) return;
    const timeout = setTimeout(() => setPendingSeek(null), 1500);
    return () => clearTimeout(timeout);
  }, [pendingSeek]);

  const max = duration > 0 ? duration : 1;
  const shown = dragValue ?? pendingSeek ?? currentTime;

  return (
    <View>
      <Slider
        style={styles.slider}
        minimumValue={0}
        maximumValue={max}
        value={Math.min(shown, max)}
        disabled={duration <= 0}
        tapToSeek
        minimumTrackTintColor={colors.accent}
        maximumTrackTintColor={colors.border}
        thumbTintColor={colors.accent}
        onSlidingStart={(v) => {
          dragging.current = true;
          setDragValue(v);
        }}
        onValueChange={(v) => {
          if (dragging.current) setDragValue(v);
        }}
        onSlidingComplete={(v) => {
          dragging.current = false;
          setDragValue(null);
          setPendingSeek(v);
          onSeek(v);
        }}
      />
      <View style={styles.times}>
        <Text style={styles.time}>{formatTime(shown)}</Text>
        <Text style={styles.time}>{formatTime(duration)}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  slider: { width: '100%', height: 40 },
  times: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 14 },
  time: { color: colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
});
