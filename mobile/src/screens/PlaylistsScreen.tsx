import { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { usePlaylists } from '../playlists';
import type { Playlist } from '../db';
import { usePlayer } from '../player/PlayerContext';
import { Artwork } from '../components/Artwork';
import { OptionsSheet, TextPrompt } from '../components/Sheet';
import { PillButton } from './shared';
import { colors } from '../theme';

/** List of playlists. Tap one to open it; "⋮" or long-press to rename or delete. */
export function PlaylistsScreen({ onOpen }: { onOpen: (id: number) => void }) {
  const { playlists, create, rename, remove } = usePlaylists();
  const { tracks } = usePlayer();
  const [creating, setCreating] = useState(false);
  const [menuFor, setMenuFor] = useState<Playlist | null>(null);
  const [renaming, setRenaming] = useState<Playlist | null>(null);

  const uriById = new Map(tracks.map((t) => [t.id, t.uri]));

  const confirmDelete = (p: Playlist) =>
    Alert.alert('Delete playlist?', `"${p.name}" will be deleted. Your songs stay on the phone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove(p.id) },
    ]);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={playlists}
        keyExtractor={(p) => String(p.id)}
        ListHeaderComponent={
          <View style={styles.header}>
            <PillButton label="＋  New playlist" onPress={() => setCreating(true)} />
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            No playlists yet. Create one here, or tap ⋮ next to any song and choose "Add to playlist".
          </Text>
        }
        renderItem={({ item }) => {
          const count = item.trackIds.filter((id) => uriById.has(id)).length;
          const firstUri = item.trackIds.map((id) => uriById.get(id)).find(Boolean);
          return (
            <Pressable
              onPress={() => onOpen(item.id)}
              onLongPress={item.systemKey ? undefined : () => setMenuFor(item)}
              style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}
            >
              <Artwork uri={firstUri} size={52} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.systemKey === 'favorites' ? '♥ ' : ''}
                  {item.name}
                </Text>
                <Text style={styles.count}>
                  {count} {count === 1 ? 'song' : 'songs'}
                </Text>
              </View>
              {item.systemKey ? (
                <View style={styles.more} />
              ) : (
                <Pressable onPress={() => setMenuFor(item)} hitSlop={12} style={styles.more}>
                  <Text style={styles.moreText}>⋮</Text>
                </Pressable>
              )}
            </Pressable>
          );
        }}
      />

      <TextPrompt
        visible={creating}
        title="New playlist"
        confirmLabel="Create"
        onClose={() => setCreating(false)}
        onConfirm={async (name) => onOpen(await create(name))}
      />
      <OptionsSheet
        visible={menuFor != null}
        title={menuFor?.name}
        onClose={() => setMenuFor(null)}
        options={
          menuFor
            ? [
                { label: 'Rename', onPress: () => setRenaming(menuFor) },
                { label: 'Delete', destructive: true, onPress: () => confirmDelete(menuFor) },
              ]
            : []
        }
      />
      <TextPrompt
        visible={renaming != null}
        title="Rename playlist"
        initialValue={renaming?.name}
        confirmLabel="Save"
        onClose={() => setRenaming(null)}
        onConfirm={(name) => renaming && rename(renaming.id, name)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, alignItems: 'flex-start' },
  empty: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 22, padding: 32 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingVertical: 8, gap: 12 },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  count: { color: colors.muted, fontSize: 13, marginTop: 2 },
  more: { width: 44, height: 52, alignItems: 'center', justifyContent: 'center' },
  moreText: { color: colors.muted, fontSize: 20 },
});
