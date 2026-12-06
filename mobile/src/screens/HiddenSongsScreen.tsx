import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePlayer } from '../player/PlayerContext';
import { Artwork } from '../components/Artwork';
import { toast } from '../components/TrackMenu';
import { subtitleFor } from '../library';
import { colors } from '../theme';

/** Songs the user hid, with a button to bring each one back. */
export function HiddenSongsScreen({ onBack }: { onBack: () => void }) {
  const { hiddenTracks, unhideTrack } = usePlayer();

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.titleRow}>
        <Pressable onPress={onBack} hitSlop={12} style={styles.back}>
          <Text style={styles.backText}>‹</Text>
        </Pressable>
        <Text style={styles.title}>Hidden songs</Text>
      </View>
      <Text style={styles.hint}>
        Hidden songs don't appear in your library, playlists or search. The files stay on your phone.
      </Text>
      <FlatList
        data={hiddenTracks}
        keyExtractor={(t) => t.id}
        ListEmptyComponent={
          <Text style={styles.empty}>No hidden songs. To hide one, tap ⋮ next to it and choose "Hide song".</Text>
        }
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Artwork uri={item.uri} size={44} />
            <View style={{ flex: 1 }}>
              <Text style={styles.name} numberOfLines={1}>
                {item.title}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {subtitleFor(item)}
              </Text>
            </View>
            <Pressable
              onPress={async () => {
                await unhideTrack(item.id);
                toast('Song is back in your library');
              }}
              style={({ pressed }) => [styles.unhide, pressed && { opacity: 0.7 }]}
            >
              <Text style={styles.unhideText}>Unhide</Text>
            </Pressable>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingBottom: 4, gap: 4 },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  backText: { color: colors.text, fontSize: 34, marginTop: -4 },
  title: { flex: 1, color: colors.text, fontSize: 22, fontWeight: '700' },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 19, paddingHorizontal: 16, paddingBottom: 12 },
  empty: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 22, padding: 32 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 12 },
  name: { color: colors.text, fontSize: 15 },
  subtitle: { color: colors.muted, fontSize: 13, marginTop: 2 },
  unhide: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  unhideText: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
