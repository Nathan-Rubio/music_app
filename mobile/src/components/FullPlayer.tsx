import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useAudioPlaylistStatus } from 'expo-audio';
import { useEffects, usePlayer, type RepeatMode } from '../player/PlayerContext';
import { usePlaylists } from '../playlists';
import { colors, gradients } from '../theme';
import { AudioEffects } from '../../modules/audio-effects';
import { effectsActive } from '../effects';
import { CoverCarousel } from './CoverCarousel';
import { EffectsSheet } from './EffectsSheet';
import { PulsingRing } from './Ring';
import { SeekBar } from './SeekBar';
import { eqActive } from '../equalizer';
import type { Track } from '../library';
import { readLyrics, type Lyrics } from '../lyrics';
import { LyricsSheet } from './LyricsSheet';
import { OptionsSheet, type SheetOption } from './Sheet';
import { toast, useTrackMenu } from './TrackMenu';

const REPEAT_LABEL: Record<RepeatMode, string> = { all: 'Repeat all', one: 'Repeat one', off: 'Repeat off' };
/** Drag further than this (or flick faster than CLOSE_VELOCITY) to close. */
const CLOSE_DISTANCE = 140;
const CLOSE_VELOCITY = 900;
const PLAY_SIZE = 64;
const RING_SIZE = 140;

/**
 * Full-screen "now playing" view. Close it by swiping down on the top half,
 * with the ⌄ button, or with Android's back gesture. Swipe the cover sideways
 * to change song.
 */
export function FullPlayer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { height } = useWindowDimensions();
  const translateY = useSharedValue(0);

  // Start at the normal position each time it opens.
  useEffect(() => {
    if (visible) translateY.value = 0;
  }, [visible, translateY]);

  const swipeDown = usePanGesture({
    activeOffsetY: 12, // only start after moving 12pt down…
    failOffsetX: [-24, 24], // …and give up if the finger moves sideways
    onUpdate: (e) => {
      'worklet';
      translateY.value = Math.max(e.translationY, 0);
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY > CLOSE_DISTANCE || e.velocityY > CLOSE_VELOCITY) {
        translateY.value = withTiming(height, { duration: 180 }, (finished) => {
          if (finished) scheduleOnRN(onClose);
        });
      } else {
        translateY.value = withSpring(0, { damping: 20, stiffness: 220 });
      }
    },
  });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View style={[styles.sheet, sheetStyle]}>
          <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
            <FullPlayerContent onClose={onClose} swipeGesture={swipeDown} />
          </SafeAreaView>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function FullPlayerContent({
  onClose,
  swipeGesture,
}: {
  onClose: () => void;
  swipeGesture: ReturnType<typeof usePanGesture>;
}) {
  const {
    playlist, queue, currentTrack, queueLabel, shuffle, repeat,
    togglePlay, next, previous, previousTrack, seekTo, toggleShuffle, cycleRepeat,
  } = usePlayer();
  const { isFavorite, toggleFavorite } = usePlaylists();
  const status = useAudioPlaylistStatus(playlist);
  const menu = useTrackMenu();
  const { width, height } = useWindowDimensions();
  const coverSize = Math.min(width - 64, height * 0.4);
  const favorite = currentTrack ? isFavorite(currentTrack.id) : false;

  const onHeart = async () => {
    if (!currentTrack) return;
    const added = await toggleFavorite(currentTrack.id);
    toast(added ? 'Added to Favorites' : 'Removed from Favorites');
  };

  return (
    <View style={styles.content}>
      {/* Top half: swipe down here to close. The controls below stay free for the seek bar. */}
      <GestureDetector gesture={swipeGesture}>
        <View style={styles.swipeArea}>
          <View style={styles.grabber} />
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

          <CoverCarousel
            queue={queue}
            current={currentTrack}
            repeat={repeat}
            size={coverSize}
            onNext={next}
            onPrevious={previousTrack}
          />

          <View style={styles.titleRow}>
            <View style={{ flex: 1 }}>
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
            {currentTrack ? (
              <LyricsButton track={currentTrack} currentTime={status.currentTime} playing={status.playing} onSeek={seekTo} />
            ) : null}
            <Pressable onPress={onHeart} hitSlop={12} style={styles.heartButton} disabled={!currentTrack}>
              <Text style={[styles.heart, favorite && { color: colors.accent }]}>{favorite ? '♥' : '♡'}</Text>
            </Pressable>
          </View>
        </View>
      </GestureDetector>

      <SeekBar currentTime={status.currentTime} duration={status.duration} onSeek={seekTo} />

      <View style={styles.controls}>
        <Pressable onPress={previous} hitSlop={10} style={styles.control}>
          <Text style={styles.controlText}>⏮</Text>
        </Pressable>
        <View style={styles.playArea}>
          {/* The ring from the app icon, around the button. */}
          <View style={styles.playRing} pointerEvents="none">
            <PulsingRing size={RING_SIZE} active={status.playing} />
          </View>
          <Pressable
            onPress={togglePlay}
            style={({ pressed }) => [styles.playButton, pressed && { opacity: 0.8 }]}
          >
            <Text style={styles.playText}>{status.playing ? '❚❚' : '▶'}</Text>
          </Pressable>
        </View>
        <Pressable onPress={next} hitSlop={10} style={styles.control}>
          <Text style={styles.controlText}>⏭</Text>
        </Pressable>
      </View>

      <View style={styles.modes}>
        <ModeButton label={shuffle ? 'Shuffle on' : 'Shuffle off'} active={shuffle} onPress={toggleShuffle} />
        <ModeButton label={REPEAT_LABEL[repeat]} active={repeat !== 'off'} onPress={cycleRepeat} />
        {AudioEffects ? <EffectsButton /> : null}
        {AudioEffects ? <SleepButton /> : null}
      </View>

      {menu.element}
    </View>
  );
}

/** Only there when the song has lyrics saved in its file. */
function LyricsButton({
  track,
  currentTime,
  playing,
  onSeek,
}: {
  track: Track;
  currentTime: number;
  playing: boolean;
  onSeek: (seconds: number) => void;
}) {
  const { effects } = useEffects();
  const [lyrics, setLyrics] = useState<Lyrics | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      setLyrics(readLyrics(track.uri));
    } catch (e) {
      console.warn('Failed to read lyrics', e);
      setLyrics(null);
    }
  }, [track]);

  return (
    <>
      {lyrics ? <ModeButton label="Lyrics" active={false} onPress={() => setOpen(true)} /> : null}
      {open ? (
        <LyricsSheet
          track={track}
          lyrics={lyrics}
          currentTime={currentTime}
          playing={playing}
          speed={effects.speed}
          onSeek={onSeek}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** On its own, so dragging the effects pad only redraws this and not the whole player. */
function EffectsButton() {
  const { effects, setEffects, equalizer } = useEffects();
  const [open, setOpen] = useState(false);
  const on = effectsActive(effects) || eqActive(equalizer);
  return (
    <>
      <ModeButton label="Effects" active={on} onPress={() => setOpen(true)} />
      <EffectsSheet visible={open} effects={effects} onChange={setEffects} onClose={() => setOpen(false)} />
    </>
  );
}

const SLEEP_MINUTES = [15, 30, 45, 60, 90];

function SleepButton() {
  const { sleepTimer, setSleepTimer } = usePlayer();
  const [open, setOpen] = useState(false);

  // Keep the minutes on the button up to date while the player is open.
  const [now, setNow] = useState(Date.now);
  const endsAt = sleepTimer && sleepTimer !== 'endOfSong' ? sleepTimer.endsAt : null;
  useEffect(() => {
    if (endsAt == null) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(interval);
  }, [endsAt]);

  // Short, so that all the buttons keep fitting on one line.
  const label =
    endsAt != null
      ? `${Math.max(1, Math.ceil((endsAt - now) / 60_000))} min`
      : sleepTimer === 'endOfSong'
        ? 'At end'
        : 'Sleep';
  const options: SheetOption[] = [
    ...(sleepTimer ? [{ label: 'Turn off', onPress: () => setSleepTimer(null), destructive: true }] : []),
    { label: 'End of this song', onPress: () => setSleepTimer('endOfSong') },
    ...SLEEP_MINUTES.map((m) => ({ label: `${m} minutes`, onPress: () => setSleepTimer(m) })),
  ];

  return (
    <>
      <ModeButton label={label} active={sleepTimer != null} onPress={() => setOpen(true)} />
      <OptionsSheet visible={open} title="Stop the music after" options={options} onClose={() => setOpen(false)} />
    </>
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
  sheet: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, paddingHorizontal: 24, paddingBottom: 16, justifyContent: 'space-between' },
  swipeArea: { gap: 20 },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginTop: 6,
    marginBottom: -12,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 4 },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerIcon: { color: colors.text, fontSize: 26 },
  headerCaption: { color: colors.muted, fontSize: 11, letterSpacing: 1, textAlign: 'center' },
  headerTitle: { color: colors.text, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: colors.text, fontSize: 22, fontWeight: '700' },
  artist: { color: colors.muted, fontSize: 16, marginTop: 4 },
  album: { color: colors.muted, fontSize: 14, marginTop: 2, opacity: 0.8 },
  heartButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heart: { color: colors.text, fontSize: 28 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 24 },
  control: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  controlText: { color: colors.text, fontSize: 30 },
  // The ring is taller than the row; it may overlap the empty space around it.
  playArea: { width: RING_SIZE, height: 104, alignItems: 'center', justifyContent: 'center' },
  playRing: { position: 'absolute', top: (104 - RING_SIZE) / 2, left: 0 },
  playButton: {
    width: PLAY_SIZE,
    height: PLAY_SIZE,
    borderRadius: PLAY_SIZE / 2,
    backgroundImage: gradients.vertical,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playText: { color: colors.background, fontSize: 24, fontWeight: '700' },
  modes: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 6 },
  mode: {
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modeActive: { backgroundImage: gradients.horizontal, borderColor: colors.accent },
  modeText: { color: colors.text, fontSize: 13, fontWeight: '600' },
});
