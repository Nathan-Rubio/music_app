import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Track } from '../library';
import { lineAt, type Lyrics } from '../lyrics';
import { colors } from '../theme';

/** After you scroll by hand, wait this long before following the song again. */
const FOLLOW_AGAIN_MS = 4000;

/** The lyrics of the song that's playing. Timed ones follow the music, and tapping a line jumps to it. */
export function LyricsSheet({
  track,
  lyrics,
  currentTime,
  playing,
  speed,
  onSeek,
  onClose,
}: {
  track: Track;
  /** null if this song has none: the screen stays open for the next one. */
  lyrics: Lyrics | null;
  currentTime: number;
  playing: boolean;
  speed: number;
  onSeek: (seconds: number) => void;
  onClose: () => void;
}) {
  const scroll = useRef<ScrollViewInstance>(null);
  const places = useRef<{ y: number; height: number }[]>([]);
  const viewHeight = useRef(0);
  const touchedAt = useRef(0);
  const active = useActiveLine(lyrics, currentTime, playing, speed);

  const follow = (animated: boolean) => {
    const place = places.current[active];
    if (!place || Date.now() - touchedAt.current < FOLLOW_AGAIN_MS) return;
    scroll.current?.scrollTo({ y: Math.max(place.y + place.height / 2 - viewHeight.current * 0.4, 0), animated });
  };
  const followRef = useRef(follow);
  followRef.current = follow;
  useEffect(() => followRef.current(true), [active]);

  // Another song: start at its top.
  useEffect(() => {
    touchedAt.current = 0;
    if (!places.current[active]) scroll.current?.scrollTo({ y: 0, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lyrics]);

  const touched = () => {
    touchedAt.current = Date.now();
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>{track.title}</Text>
            <Text style={styles.artist} numberOfLines={1}>{track.artist ?? 'Unknown artist'}</Text>
          </View>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={styles.done}>Done</Text>
          </Pressable>
        </View>
        <ScrollView
          ref={scroll}
          key={track.id}
          contentContainerStyle={styles.lines}
          onLayout={(e) => {
            viewHeight.current = e.nativeEvent.layout.height;
          }}
          onContentSizeChange={() => followRef.current(false)}
          onScrollBeginDrag={touched}
          onScrollEndDrag={touched}
          onMomentumScrollEnd={touched}
        >
          {!lyrics ? <Text style={styles.none}>No lyrics for this song</Text> : null}
          {lyrics?.lines.map((line, i) => (
            <Pressable
              key={i}
              disabled={line.time == null}
              onLayout={(e) => {
                places.current[i] = e.nativeEvent.layout;
              }}
              onPress={() => {
                touchedAt.current = 0;
                onSeek(line.time!);
              }}
            >
              <Text
                style={[
                  lyrics.synced ? styles.line : styles.plainLine,
                  lyrics.synced && i < active && styles.sung,
                  lyrics.synced && i === active && styles.active,
                ]}
              >
                {line.text || (lyrics.synced ? '♪' : ' ')}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

/** The player reports its position about twice a second; in between, a timer switches lines on time. */
function useActiveLine(lyrics: Lyrics | null, currentTime: number, playing: boolean, speed: number): number {
  const [, redraw] = useState(0);
  const reported = useRef({ time: currentTime, at: Date.now() });
  if (reported.current.time !== currentTime) reported.current = { time: currentTime, at: Date.now() };
  const elapsed = playing ? Math.min((Date.now() - reported.current.at) / 1000, 1) * speed : 0;
  const now = currentTime + elapsed;
  const active = lyrics?.synced ? lineAt(lyrics.lines, now) : -1;
  const next = lyrics?.synced ? lyrics.lines[active + 1]?.time : null;

  useEffect(() => {
    if (!playing || next == null) return;
    const wait = ((next - now) / speed) * 1000;
    if (wait > 1000) return; // The next report comes first.
    const timeout = setTimeout(() => redraw((n) => n + 1), Math.max(wait, 0) + 10);
    return () => clearTimeout(timeout);
  });
  return active;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  artist: { color: colors.muted, fontSize: 14, marginTop: 2 },
  done: { color: colors.accent, fontSize: 15, fontWeight: '700' },
  lines: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 200 },
  line: { color: colors.text, fontSize: 22, lineHeight: 30, fontWeight: '700', paddingVertical: 7, opacity: 0.75 },
  plainLine: { color: colors.text, fontSize: 18, lineHeight: 28 },
  none: { color: colors.muted, fontSize: 16, textAlign: 'center', marginTop: 80 },
  sung: { opacity: 0.4 },
  active: { color: colors.accent, opacity: 1 },
});
