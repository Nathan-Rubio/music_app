import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAudioPlaylistStatus } from 'expo-audio';
import { subtitleFor } from '../library';
import { usePlayer } from '../player/PlayerContext';
import { colors } from '../theme';
import { Artwork } from './Artwork';

/**
 * Bar at the bottom while a song is loaded. Tap it to open the full-screen player.
 * Only this bar and the full player subscribe to playback progress, so the song
 * lists don't re-render while music plays.
 */
export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const { playlist, currentTrack, togglePlay, next } = usePlayer();
  const status = useAudioPlaylistStatus(playlist);

  if (!currentTrack) return null;
  const progress = status.duration > 0 ? Math.min(status.currentTime / status.duration, 1) : 0;

  return (
    <View style={styles.container}>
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  progressTrack: { height: 2, backgroundColor: colors.border },
  progressFill: { height: 2, backgroundColor: colors.accent },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, gap: 12 },
  text: { flex: 1 },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 2 },
  button: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: colors.text, fontSize: 20 },
});
