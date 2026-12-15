import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { app } from 'electron';

/**
 * Small settings file the app remembers between launches. On Windows it's
 * stored in %APPDATA%\offline-music-desktop\settings.json.
 */
export type Settings = {
  musicFolder?: string;
  /** AcoustID application key (free, from https://acoustid.org/new-application). */
  acoustIdKey?: string;
};

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json');
}

export function loadSettings(): Settings {
  try {
    return JSON.parse(readFileSync(settingsPath(), 'utf-8')) as Settings;
  } catch {
    // Missing or unreadable file: start with defaults.
    return {};
  }
}

export function saveSettings(changes: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...changes };
  const file = settingsPath();
  if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true });
  // Write to a temporary file first, then swap it in, so a crash mid-write
  // can't leave a half-written settings file.
  writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2));
  renameSync(`${file}.tmp`, file);
  return next;
}
