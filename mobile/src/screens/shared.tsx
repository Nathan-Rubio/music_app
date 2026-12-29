import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, gradients } from '../theme';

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
  trailing,
}: {
  caption: string;
  actions: { label: string; onPress: () => void }[];
  /** Shown at the right of the caption, e.g. a sort button. */
  trailing?: { label: string; onPress: () => void };
}) {
  return (
    <View style={styles.header}>
      <View style={styles.captionRow}>
        <Text style={[styles.caption, { flex: 1 }]} numberOfLines={1}>
          {caption}
        </Text>
        {trailing && (
          <Pressable onPress={trailing.onPress} hitSlop={10}>
            <Text style={styles.trailing}>{trailing.label}</Text>
          </Pressable>
        )}
      </View>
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
  pillPrimary: { backgroundImage: gradients.horizontal },
  pillSecondary: { borderWidth: 1, borderColor: colors.border },
  pillText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  header: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12, gap: 12 },
  caption: { color: colors.muted, fontSize: 13 },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trailing: { color: colors.text, fontSize: 13, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 10 },
});
