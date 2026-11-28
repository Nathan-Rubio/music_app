import { useEffect, useState } from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { getArtwork } from '../artwork';
import { colors } from '../theme';

type Props = { uri: string | undefined; size: number; radius?: number };

/** Album cover for a song, or a music-note placeholder when it has none. */
export function Artwork({ uri, size, radius = 6 }: Props) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setSrc(null);
    if (uri) {
      getArtwork(uri, PixelRatio.getPixelSizeForLayoutSize(size)).then((result) => {
        if (!cancelled) setSrc(result);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [uri, size]);

  const box = { width: size, height: size, borderRadius: radius };
  return (
    <View style={[styles.placeholder, box]}>
      <Text style={[styles.note, { fontSize: size * 0.4 }]}>♪</Text>
      {src && <Image source={{ uri: src }} style={[StyleSheet.absoluteFill, box]} transition={150} />}
    </View>
  );
}

const styles = StyleSheet.create({
  placeholder: {
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  note: { color: colors.muted },
});
