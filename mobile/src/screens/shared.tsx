import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

export function PillButton({
  label,
  onPress,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
}) {
  const primary = variant === 'primary';
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.pill,
        primary ? styles.pillPrimary : styles.pillSecondary,
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={[styles.pillText, primary && { color: colors.background }]}>{label}</Text>
    </Pressable>
  );
}

/** Caption plus Play / Shuffle buttons shown above a song list. */
export function ListHeader({
  caption,
  actions,
}: {
  caption: string;
  actions: { label: string; onPress: () => void }[];
}) {
  return (
    <View style={styles.header}>
      <Text style={styles.caption}>{caption}</Text>
      <View style={styles.actions}>
        {actions.map((a, i) => (
          <PillButton key={a.label} label={a.label} onPress={a.onPress} variant={i === 0 ? 'primary' : 'secondary'} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, alignItems: 'center' },
  pillPrimary: { backgroundColor: colors.accent },
  pillSecondary: { borderWidth: 1, borderColor: colors.border },
  pillText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  header: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 12 },
  caption: { color: colors.muted, fontSize: 13 },
  actions: { flexDirection: 'row', gap: 10 },
});
