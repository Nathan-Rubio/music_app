import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAudioPlaylistStatus, type AudioPlaylist } from 'expo-audio';
import { formatTime, type Track } from './library';
import { colors } from './theme';

type Props = {
  playlist: AudioPlaylist;
  tracks: Track[];
  hasStarted: boolean;
};

/**
 * Bottom bar with the current song and controls. It's the only component that
 * subscribes to playback status (about twice per second), so the long song list
 * doesn't re-render while music plays.
 */
export function NowPlayingBar({ playlist, tracks, hasStarted }: Props) {
  const status = useAudioPlaylistStatus(playlist);
  const track = hasStarted ? tracks[status.currentIndex] : undefined;
  const progress = status.duration > 0 ? status.currentTime / status.duration : 0;

  return (
    <View style={styles.container}>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.min(progress, 1) * 100}%` }]} />
      </View>

      <Text style={styles.title} numberOfLines={1}>
        {track ? track.title : 'Tap a song to start'}
      </Text>
      <Text style={styles.time}>
        {track ? `${formatTime(status.currentTime)} / ${formatTime(status.duration)}` : ' '}
      </Text>

      <View style={styles.controls}>
        <ControlButton label="⏮" onPress={() => playlist.previous()} disabled={!track} />
        <ControlButton
          label={status.playing ? '⏸' : '▶'}
          onPress={() => (status.playing ? playlist.pause() : playlist.play())}
          disabled={!track}
          big
        />
        <ControlButton label="⏭" onPress={() => playlist.next()} disabled={!track} />
      </View>
    </View>
  );
}

function ControlButton({
  label,
  onPress,
  disabled,
  big,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  big?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={12}
      style={({ pressed }) => [
        styles.button,
        big && styles.bigButton,
        pressed && { opacity: 0.6 },
        disabled && { opacity: 0.3 },
      ]}
    >
      <Text style={[styles.buttonText, big && styles.bigButtonText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  progressTrack: { height: 3, backgroundColor: colors.border, marginHorizontal: -20, marginBottom: 12 },
  progressFill: { height: 3, backgroundColor: colors.accent },
  title: { color: colors.text, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  time: { color: colors.muted, fontSize: 12, textAlign: 'center', marginTop: 2 },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 36, marginTop: 8 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  bigButton: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.accent },
  buttonText: { color: colors.text, fontSize: 24 },
  bigButtonText: { color: colors.background, fontSize: 26 },
});
