import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Updates from 'expo-updates';
import { getSetting, setSetting } from '../db';
import { CHANGELOG } from '../changelog';
import { colors } from '../theme';

const LAST_SEEN_KEY = 'lastSeenUpdateId';

/**
 * Two pop-ups for over-the-air updates:
 * 1. "Update ready": a new version finished downloading in the background.
 * 2. "App updated": shown once after the app starts on a new version.
 *
 * Updates are off in development, so these only appear in installed builds.
 */
export function UpdateNotices() {
  const { isUpdatePending } = Updates.useUpdates();
  const [readyDismissed, setReadyDismissed] = useState(false);
  const [showUpdated, setShowUpdated] = useState(false);

  // Did we just start on a version the user hasn't seen yet?
  useEffect(() => {
    if (!Updates.isEnabled || !Updates.updateId) return;
    const current = Updates.updateId;
    (async () => {
      try {
        const lastSeen = await getSetting(LAST_SEEN_KEY);
        // First launch of a fresh install shows nothing; a downloaded update does.
        const isNewVersion = lastSeen ? lastSeen !== current : !Updates.isEmbeddedLaunch;
        if (isNewVersion) setShowUpdated(true);
        await setSetting(LAST_SEEN_KEY, current);
      } catch (e) {
        console.warn('Failed to check update notice', e);
      }
    })();
  }, []);

  const latest = CHANGELOG[0];

  if (isUpdatePending && !readyDismissed) {
    return (
      <Notice
        title="Update ready"
        message="A new version has been downloaded. Restart the app to use it. Music will stop for a moment."
        primary={{ label: 'Restart now', onPress: () => Updates.reloadAsync().catch(() => {}) }}
        secondary={{ label: 'Later', onPress: () => setReadyDismissed(true) }}
      />
    );
  }

  if (showUpdated) {
    return (
      <Notice
        title="App updated"
        message={latest ? `What's new: ${latest.title}` : 'You are now on the latest version.'}
        notes={latest?.notes}
        primary={{ label: 'Nice!', onPress: () => setShowUpdated(false) }}
      />
    );
  }

  return null;
}

type Action = { label: string; onPress: () => void };

function Notice({
  title,
  message,
  notes,
  primary,
  secondary,
}: {
  title: string;
  message: string;
  notes?: string[];
  primary: Action;
  secondary?: Action;
}) {
  const close = secondary?.onPress ?? primary.onPress;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.badge}>♪</Text>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          {notes && notes.length > 0 && (
            <View style={styles.notes}>
              {notes.map((note) => (
                <Text key={note} style={styles.note}>
                  •  {note}
                </Text>
              ))}
            </View>
          )}
          <View style={styles.buttons}>
            {secondary && (
              <Pressable onPress={secondary.onPress} style={[styles.button, styles.secondary]}>
                <Text style={styles.secondaryText}>{secondary.label}</Text>
              </Pressable>
            )}
            <Pressable
              onPress={primary.onPress}
              style={({ pressed }) => [styles.button, styles.primary, pressed && { opacity: 0.8 }]}
            >
              <Text style={styles.primaryText}>{primary.label}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop, justifyContent: 'center', padding: 28 },
  card: { backgroundColor: colors.surface, borderRadius: 20, padding: 24, alignItems: 'center', gap: 10 },
  badge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.accent,
    color: colors.background,
    fontSize: 26,
    textAlign: 'center',
    textAlignVertical: 'center',
    overflow: 'hidden',
  },
  title: { color: colors.text, fontSize: 20, fontWeight: '700', marginTop: 4 },
  message: { color: colors.muted, fontSize: 15, textAlign: 'center', lineHeight: 21 },
  notes: { alignSelf: 'stretch', gap: 6, marginTop: 4 },
  note: { color: colors.text, fontSize: 14, lineHeight: 20 },
  buttons: { flexDirection: 'row', gap: 12, marginTop: 10, alignSelf: 'stretch' },
  button: { flex: 1, paddingVertical: 12, borderRadius: 999, alignItems: 'center' },
  primary: { backgroundColor: colors.accent },
  primaryText: { color: colors.background, fontSize: 15, fontWeight: '700' },
  secondary: { borderWidth: 1, borderColor: colors.border },
  secondaryText: { color: colors.text, fontSize: 15, fontWeight: '600' },
});
