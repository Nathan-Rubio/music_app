import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { usePermissions } from 'expo-media-library';
import { formatTime, scanMusic, type Track } from './src/library';
import { usePlayer } from './src/usePlayer';
import { NowPlayingBar } from './src/NowPlayingBar';
import { colors } from './src/theme';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <Root />
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

/** Asks for permission to read audio files, then shows the library. */
function Root() {
  const [permission, requestPermission] = usePermissions({ granularPermissions: ['audio'] });

  if (!permission) {
    return <Centered><ActivityIndicator color={colors.accent} /></Centered>;
  }

  if (!permission.granted) {
    return (
      <Centered>
        <Text style={styles.heading}>Offline Music</Text>
        <Text style={styles.body}>
          To find the songs on your phone, the app needs permission to read your audio files.
        </Text>
        {permission.canAskAgain ? (
          <PrimaryButton label="Allow access" onPress={requestPermission} />
        ) : (
          <Text style={styles.body}>
            Permission was denied. Turn on "Music and audio" for Offline Music in Android Settings → Apps.
          </Text>
        )}
      </Centered>
    );
  }

  return <Library />;
}

function Library() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [scanning, setScanning] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentIndex, setCurrentIndex] = useState<number | null>(null);

  const { playlist, playTrack } = usePlayer(tracks);

  const rescan = useCallback(async () => {
    setScanning(true);
    setError(null);
    try {
      setTracks(await scanMusic());
      setCurrentIndex(null); // a rescan rebuilds the playlist from scratch
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    rescan();
  }, [rescan]);

  // Keep the highlighted row in sync when the song changes on its own
  // (end of song, lock-screen buttons, headphone buttons).
  useEffect(() => {
    const sub = playlist.addListener('trackChanged', ({ currentIndex }) => setCurrentIndex(currentIndex));
    return () => sub.remove();
  }, [playlist]);

  const onPressTrack = useCallback(
    (index: number) => {
      playTrack(index);
      setCurrentIndex(index);
    },
    [playTrack],
  );

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.heading}>Songs</Text>
        <Pressable onPress={rescan} disabled={scanning} hitSlop={10}>
          <Text style={[styles.link, scanning && { opacity: 0.4 }]}>{scanning ? 'Scanning…' : 'Rescan'}</Text>
        </Pressable>
      </View>
      <Text style={styles.count}>{tracks.length} songs on this device</Text>

      {error ? (
        <Centered><Text style={styles.body}>Couldn't scan your music: {error}</Text></Centered>
      ) : !scanning && tracks.length === 0 ? (
        <Centered>
          <Text style={styles.body}>
            No songs found. Copy some music files (MP3, M4A, FLAC, OGG…) into your phone's Music or
            Download folder, then tap Rescan.
          </Text>
        </Centered>
      ) : (
        <FlatList
          data={tracks}
          keyExtractor={(t) => t.uri}
          extraData={currentIndex}
          renderItem={({ item, index }) => (
            <TrackRow track={item} active={index === currentIndex} onPress={() => onPressTrack(index)} />
          )}
          initialNumToRender={20}
          windowSize={11}
        />
      )}

      <NowPlayingBar playlist={playlist} tracks={tracks} hasStarted={currentIndex !== null} />
    </View>
  );
}

function TrackRow({ track, active, onPress }: { track: Track; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}>
      <Text style={[styles.rowTitle, active && { color: colors.accent }]} numberOfLines={1}>
        {track.title}
      </Text>
      {track.durationMs != null && <Text style={styles.rowTime}>{formatTime(track.durationMs / 1000)}</Text>}
    </Pressable>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={styles.centered}>{children}</View>;
}

function PrimaryButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.primaryButton, pressed && { opacity: 0.7 }]}>
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  heading: { color: colors.text, fontSize: 28, fontWeight: '700' },
  body: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 22 },
  link: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  count: { color: colors.muted, fontSize: 13, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowTitle: { flex: 1, color: colors.text, fontSize: 15 },
  rowTime: { color: colors.muted, fontSize: 13, fontVariant: ['tabular-nums'] },
  primaryButton: { backgroundColor: colors.accent, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 999 },
  primaryButtonText: { color: colors.background, fontSize: 16, fontWeight: '700' },
});
