import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors } from '../theme';

export type SheetOption = {
  label: string;
  onPress: () => void;
  destructive?: boolean;
};

/** A menu that slides up from the bottom of the screen. */
export function OptionsSheet({
  visible,
  title,
  options,
  onClose,
}: {
  visible: boolean;
  title?: string;
  options: SheetOption[];
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={styles.sheet}>
        {title ? (
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
        ) : null}
        <ScrollView style={{ maxHeight: 420 }}>
          {options.map((option) => (
            <Pressable
              key={option.label}
              onPress={() => {
                onClose();
                option.onPress();
              }}
              style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surfaceRaised }]}
            >
              <Text style={[styles.optionText, option.destructive && { color: colors.danger }]}>
                {option.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable onPress={onClose} style={styles.option}>
          <Text style={[styles.optionText, { color: colors.muted, textAlign: 'center' }]}>Cancel</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/** A small dialog with one text field, e.g. for naming a playlist. */
export function TextPrompt({
  visible,
  title,
  initialValue = '',
  confirmLabel,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  title: string;
  initialValue?: string;
  confirmLabel: string;
  onConfirm: (value: string) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  useEffect(() => {
    if (visible) setValue(initialValue);
  }, [visible, initialValue]);

  const trimmed = value.trim();
  const submit = () => {
    if (!trimmed) return;
    onClose();
    onConfirm(trimmed);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.center}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.backdrop }]} />
        </Pressable>
        <View style={styles.dialog}>
          <Text style={styles.dialogTitle}>{title}</Text>
          <TextInput
            value={value}
            onChangeText={setValue}
            autoFocus
            placeholder="Playlist name"
            placeholderTextColor={colors.muted}
            style={styles.input}
            onSubmitEditing={submit}
            returnKeyType="done"
            maxLength={80}
          />
          <View style={styles.dialogButtons}>
            <Pressable onPress={onClose} hitSlop={8}>
              <Text style={[styles.dialogButton, { color: colors.muted }]}>Cancel</Text>
            </Pressable>
            <Pressable onPress={submit} disabled={!trimmed} hitSlop={8}>
              <Text style={[styles.dialogButton, !trimmed && { opacity: 0.4 }]}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingTop: 8,
    paddingBottom: 16,
  },
  title: {
    color: colors.muted,
    fontSize: 13,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  option: { paddingHorizontal: 20, paddingVertical: 15 },
  optionText: { color: colors.text, fontSize: 16 },
  center: { flex: 1, justifyContent: 'center', padding: 32 },
  dialog: { backgroundColor: colors.surface, borderRadius: 16, padding: 20, gap: 16 },
  dialogTitle: { color: colors.text, fontSize: 18, fontWeight: '600' },
  input: {
    color: colors.text,
    fontSize: 16,
    borderBottomWidth: 2,
    borderBottomColor: colors.accent,
    paddingVertical: 8,
  },
  dialogButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 28 },
  dialogButton: { color: colors.accent, fontSize: 15, fontWeight: '700' },
});
