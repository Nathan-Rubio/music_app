import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { EQ_BANDS, EQ_MAX_DB, EQ_PRESETS, formatDb, sameEq } from '../equalizer';
import { useEffects } from '../player/PlayerContext';
import { colors, gradients } from '../theme';

/** The "Equalizer" side of the effects sheet: one slider per band, and even volume. */
export function EqualizerPane() {
  const { equalizer, setEqualizer, evenVolume, setEvenVolume } = useEffects();
  return (
    <>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={styles.presets}
      >
        {EQ_PRESETS.map((preset) => {
          const active = sameEq(preset.bands, equalizer);
          return (
            <Pressable
              key={preset.label}
              onPress={() => setEqualizer(preset.bands)}
              style={[styles.preset, active && styles.presetActive]}
            >
              <Text style={[styles.presetText, active && { color: colors.background }]}>{preset.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.bands}>
        {EQ_BANDS.map((name, i) => (
          <View key={name} style={styles.row}>
            <Text style={styles.band}>{name}</Text>
            <Slider
              style={styles.slider}
              minimumValue={-EQ_MAX_DB}
              maximumValue={EQ_MAX_DB}
              step={1}
              value={equalizer[i]}
              onValueChange={(db) => setEqualizer(equalizer.map((old, k) => (k === i ? Math.round(db) : old)))}
              minimumTrackTintColor={equalizer[i] === 0 ? colors.border : colors.accent}
              maximumTrackTintColor={colors.border}
              thumbTintColor={colors.accent}
              accessibilityLabel={name}
            />
            <Text style={styles.value}>{formatDb(equalizer[i])}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.hint}>Low sounds at the top, high sounds at the bottom</Text>

      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Even volume</Text>
          <Text style={styles.hint}>
            Plays quiet and loud songs at a similar level. Works for songs measured by the desktop app.
          </Text>
        </View>
        <Switch
          value={evenVolume}
          onValueChange={setEvenVolume}
          trackColor={{ false: colors.border, true: colors.accent }}
          thumbColor={colors.text}
          accessibilityLabel="Even volume"
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  presets: { gap: 8 },
  preset: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  presetActive: { backgroundImage: gradients.horizontal, borderColor: colors.accent },
  presetText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  bands: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  band: { color: colors.text, fontSize: 14, fontWeight: '600', width: 58 },
  slider: { flex: 1, height: 52 },
  value: { color: colors.muted, fontSize: 13, width: 50, textAlign: 'right', fontVariant: ['tabular-nums'] },
  label: { color: colors.text, fontSize: 15, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 12 },
});
