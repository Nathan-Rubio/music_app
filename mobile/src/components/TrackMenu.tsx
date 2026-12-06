import { useState } from 'react';
import { Platform, ToastAndroid } from 'react-native';
import type { Track } from '../library';
import { usePlaylists } from '../playlists';
import { usePlayer } from '../player/PlayerContext';
import { OptionsSheet, TextPrompt, type SheetOption } from './Sheet';

type Step = 'menu' | 'pickPlaylist' | 'newPlaylist' | null;

/**
 * The "⋮" menu for a song: favorite it, add it to a playlist (existing or new),
 * hide it, plus any extra options the screen provides (e.g. "Remove from this
 * playlist").
 *
 * Usage: `const menu = useTrackMenu(); ... menu.open(track, extraOptions)`,
 * and render `menu.element` once in the screen.
 */
export function useTrackMenu() {
  const { playlists, addTrack, create, isFavorite, toggleFavorite } = usePlaylists();
  const { hideTrack } = usePlayer();
  const [track, setTrack] = useState<Track | null>(null);
  const [extra, setExtra] = useState<SheetOption[]>([]);
  const [step, setStep] = useState<Step>(null);

  const open = (t: Track, extraOptions: SheetOption[] = []) => {
    setTrack(t);
    setExtra(extraOptions);
    setStep('menu');
  };
  const close = () => setStep(null);

  const addTo = async (playlistId: number, playlistName: string) => {
    if (!track) return;
    await addTrack(playlistId, track.id);
    toast(`Added to ${playlistName}`);
  };

  const toggleFavoriteWithToast = async (trackId: string) => {
    const added = await toggleFavorite(trackId);
    toast(added ? 'Added to Favorites' : 'Removed from Favorites');
  };

  const element = (
    <>
      <OptionsSheet
        visible={step === 'menu'}
        title={track?.title}
        onClose={close}
        options={[
          {
            label: track && isFavorite(track.id) ? '♡  Remove from Favorites' : '♥  Add to Favorites',
            onPress: () => track && toggleFavoriteWithToast(track.id),
          },
          { label: '＋  Add to playlist…', onPress: () => setStep('pickPlaylist') },
          ...extra,
          {
            label: '⊘  Hide song',
            onPress: async () => {
              if (!track) return;
              await hideTrack(track.id);
              toast('Song hidden. Find it under ⋮ → Hidden songs.');
            },
          },
        ]}
      />
      <OptionsSheet
        visible={step === 'pickPlaylist'}
        title="Add to playlist"
        onClose={close}
        options={[
          { label: '＋  New playlist…', onPress: () => setStep('newPlaylist') },
          ...playlists
            .filter((p) => p.systemKey == null)
            .map((p) => ({ label: p.name, onPress: () => addTo(p.id, p.name) })),
        ]}
      />
      <TextPrompt
        visible={step === 'newPlaylist'}
        title="New playlist"
        confirmLabel="Create"
        onClose={close}
        onConfirm={async (name) => {
          const id = await create(name);
          await addTo(id, name);
        }}
      />
    </>
  );

  return { open, element };
}

export function toast(message: string) {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
}
