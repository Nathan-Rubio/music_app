import { useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { usePermissions } from 'expo-media-library';
import { PlayerProvider, usePlayer } from './src/player/PlayerContext';
import { PlaylistsProvider } from './src/playlists';
import { SongsScreen } from './src/screens/SongsScreen';
import { PlaylistsScreen } from './src/screens/PlaylistsScreen';
import { PlaylistDetailScreen } from './src/screens/PlaylistDetailScreen';
import { HiddenSongsScreen } from './src/screens/HiddenSongsScreen';
import { AlbumsScreen, ArtistsScreen, CollectionScreen, type OpenCollection } from './src/screens/BrowseScreens';
import { OptionsSheet } from './src/components/Sheet';
import { MiniPlayer } from './src/components/MiniPlayer';
import { FullPlayer } from './src/components/FullPlayer';
import { PillButton } from './src/screens/shared';
import { UpdateNotices } from './src/components/UpdateNotices';
import { PulsingRing, Ring } from './src/components/Ring';
import { colors, gradients } from './src/theme';

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
          <PermissionGate />
        </SafeAreaView>
        <UpdateNotices />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** Asks for permission to read audio files, then shows the app. */
function PermissionGate() {
  const [permission, requestPermission] = usePermissions({ granularPermissions: ['audio'] });

  if (!permission) {
    return (
      <View style={styles.center}>
        <PulsingRing size={120} active />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={styles.center}>
        <Ring size={140} />
        <Text style={styles.heading}>Offline Music</Text>
        <Text style={styles.body}>
          To find the songs on your phone, the app needs permission to read your audio files.
        </Text>
        {permission.canAskAgain ? (
          <PillButton label="Allow access" onPress={requestPermission} />
        ) : (
          <Text style={styles.body}>
            Permission was denied. Turn on "Music and audio" for Offline Music in Android Settings → Apps.
          </Text>
        )}
      </View>
    );
  }

  return (
    <PlaylistsProvider>
      <PlayerProvider>
        <Main />
      </PlayerProvider>
    </PlaylistsProvider>
  );
}

type Tab = 'songs' | 'albums' | 'artists' | 'playlists';

const TABS: { tab: Tab; label: string }[] = [
  { tab: 'songs', label: 'Songs' },
  { tab: 'albums', label: 'Albums' },
  { tab: 'artists', label: 'Artists' },
  { tab: 'playlists', label: 'Playlists' },
];

function Main() {
  const [tab, setTab] = useState<Tab>('songs');
  const [openPlaylistId, setOpenPlaylistId] = useState<number | null>(null);
  const [openCollection, setOpenCollection] = useState<OpenCollection | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { hiddenTracks, rescan } = usePlayer();
  const onMainScreen = openPlaylistId == null && openCollection == null && !hiddenOpen;

  // Android back button: leave an open screen before leaving the app.
  // (The full-screen player is a Modal and handles back by itself.)
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (hiddenOpen) {
        setHiddenOpen(false);
        return true;
      }
      if (openPlaylistId != null) {
        setOpenPlaylistId(null);
        return true;
      }
      if (openCollection != null) {
        setOpenCollection(null);
        return true;
      }
      if (tab !== 'songs') {
        setTab('songs');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [openPlaylistId, openCollection, hiddenOpen, tab]);

  return (
    <View style={styles.screen}>
      {onMainScreen && (
        <View style={styles.tabs}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabList}
            style={{ flex: 1 }}
          >
            {TABS.map((t) => (
              <TabButton key={t.tab} label={t.label} active={tab === t.tab} onPress={() => setTab(t.tab)} />
            ))}
          </ScrollView>
          <Pressable onPress={() => setMenuOpen(true)} hitSlop={12} style={styles.menuButton}>
            <Text style={styles.menuIcon}>⋮</Text>
          </Pressable>
        </View>
      )}

      <View style={{ flex: 1 }}>
        {hiddenOpen ? (
          <HiddenSongsScreen onBack={() => setHiddenOpen(false)} />
        ) : openPlaylistId != null ? (
          <PlaylistDetailScreen playlistId={openPlaylistId} onBack={() => setOpenPlaylistId(null)} />
        ) : openCollection != null ? (
          <CollectionScreen open={openCollection} onBack={() => setOpenCollection(null)} />
        ) : tab === 'songs' ? (
          <SongsScreen />
        ) : tab === 'albums' ? (
          <AlbumsScreen onOpen={setOpenCollection} />
        ) : tab === 'artists' ? (
          <ArtistsScreen onOpen={setOpenCollection} />
        ) : (
          <PlaylistsScreen onOpen={setOpenPlaylistId} />
        )}
      </View>

      <OptionsSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        options={[
          {
            label: `Hidden songs${hiddenTracks.length > 0 ? ` (${hiddenTracks.length})` : ''}`,
            onPress: () => setHiddenOpen(true),
          },
          { label: 'Rescan library', onPress: rescan },
        ]}
      />

      <MiniPlayer onOpen={() => setPlayerOpen(true)} />
      <FullPlayer visible={playerOpen} onClose={() => setPlayerOpen(false)} />
    </View>
  );
}

function TabButton({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8}>
      <Text style={[styles.tab, active && styles.tabActive]}>{label}</Text>
      <View style={[styles.tabBar, active && styles.tabBarActive]} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 },
  heading: { color: colors.text, fontSize: 28, fontWeight: '700' },
  body: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 22 },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 4,
    paddingTop: 12,
    paddingBottom: 12,
  },
  // Four tabs may not fit a narrow phone; the row scrolls sideways if needed.
  tabList: { gap: 16, paddingLeft: 16, paddingRight: 8, alignItems: 'center' },
  menuButton: { width: 44, height: 40, alignItems: 'center', justifyContent: 'center' },
  menuIcon: { color: colors.text, fontSize: 24 },
  tab: { color: colors.muted, fontSize: 20, fontWeight: '700' },
  tabActive: { color: colors.text },
  tabBar: { height: 4, width: 24, borderRadius: 2, marginTop: 4 },
  tabBarActive: { backgroundImage: gradients.horizontal },
});
