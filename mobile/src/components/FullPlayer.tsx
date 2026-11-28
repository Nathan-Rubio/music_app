import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAudioPlaylistStatus } from 'expo-audio';
import { usePlayer, type RepeatMode } from '../player/PlayerContext';
import { colors } from '../theme';
import { Artwork } from './Artwork';
import { SeekBar } from './SeekBar';
import { useTrackMenu } from './TrackMenu';

const REPEAT_LABEL: Record<RepeatMode, string> = { all: 'Repeat all', one: 'Repeat one', off: 'Repeat off' };

/** Full-screen "now playing" view. Close with the ⌄ button or Android's back gesture. */
export function FullPlayer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <FullPlayerContent onClose={onClose} />
      </SafeAreaView>
    </Modal>
  );
}

function FullPlayerContent({ onClose }: { onClose: () => void }) {
  const {
    playlist, currentTrack, queueLabel, shuffle, repeat,
    togglePlay, next, previous, seekTo, toggleShuffle, cycleRepeat,
  } = usePlayer();
  const status = useAudioPlaylistStatus(playlist);
  const menu = useTrackMenu();
  const { width, height } = useWindowDimensions();
  const coverSize = Math.min(width - 64, height * 0.42);

  return (
    <View style={styles.content}>
      <View style={styles.header}>
        <Pressable onPress={onClose} hitSlop={12} style={styles.headerButton}>
          <Text style={styles.headerIcon}>⌄</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerCaption}>PLAYING FROM</Text>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {queueLabel ?? 'Your music'}
          </Text>
        </View>
        <Pressable
          onPress={() => currentTrack && menu.open(currentTrack)}
          hitSlop={12}
          style={styles.headerButton}
          disabled={!currentTrack}
        >
          <Text style={styles.headerIcon}>⋮</Text>
        </Pressable>
      </View>

      <View style={styles.coverWrap}>
        <Artwork uri={currentTrack?.uri} size={coverSize} radius={12} />
      </View>

      <View>
        <Text style={styles.title} numberOfLines={2}>
          {currentTrack?.title ?? 'Nothing playing'}
        </Text>
        <Text style={styles.artist} numberOfLines={1}>
          {currentTrack?.artist ?? 'Unknown artist'}
        </Text>
        {currentTrack?.album ? (
          <Text style={styles.album} numberOfLines={1}>
            {currentTrack.album}
          </Text>
        ) : null}
      </View>

      <SeekBar currentTime={status.currentTime} duration={status.duration} onSeek={seekTo} />

      <View style={styles.controls}>
        <Pressable onPress={previous} hitSlop={10} style={styles.control}>
          <Text style={styles.controlText}>⏮</Text>
        </Pressable>
        <Pressable
          onPress={togglePlay}
          style={({ pressed }) => [styles.playButton, pressed && { opacity: 0.8 }]}
        >
          <Text style={styles.playText}>{status.playing ? '❚❚' : '▶'}</Text>
        </Pressable>
        <Pressable onPress={next} hitSlop={10} style={styles.control}>
          <Text style={styles.controlText}>⏭</Text>
        </Pressable>
      </View>

      <View style={styles.modes}>
        <ModeButton label={shuffle ? 'Shuffle on' : 'Shuffle off'} active={shuffle} onPress={toggleShuffle} />
        <ModeButton label={REPEAT_LABEL[repeat]} active={repeat !== 'off'} onPress={cycleRepeat} />
      </View>

      {menu.element}
    </View>
  );
}

function ModeButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.mode, active && styles.modeActive, pressed && { opacity: 0.7 }]}
    >
      <Text style={[styles.modeText, active && { color: colors.background }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, paddingHorizontal: 24, paddingBottom: 16, justifyContent: 'space-between' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerIcon: { color: colors.text, fontSize: 26 },
  headerCaption: { color: colors.muted, fontSize: 11, letterSpacing: 1, textAlign: 'center' },
  headerTitle: { color: colors.text, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  coverWrap: { alignItems: 'center' },
  title: { color: colors.text, fontSize: 22, fontWeight: '700' },
  artist: { color: colors.muted, fontSize: 16, marginTop: 4 },
  album: { color: colors.muted, fontSize: 14, marginTop: 2, opacity: 0.8 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 40 },
  control: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  controlText: { color: colors.text, fontSize: 30 },
  playButton: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playText: { color: colors.background, fontSize: 28, fontWeight: '700' },
  modes: { flexDirection: 'row', justifyContent: 'center', gap: 12 },
  mode: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  modeText: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
