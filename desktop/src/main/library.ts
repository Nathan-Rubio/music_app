import { readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { FolderSummary } from '../shared/api';

/** File types the phone app can play. */
export const AUDIO_EXTENSIONS = new Set(['.mp3', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wav']);

/**
 * Walks the music folder and every folder inside it, counting audio files.
 * Hidden folders (starting with ".") and folders we aren't allowed to open
 * are skipped instead of stopping the whole scan.
 */
export async function summarizeFolder(root: string): Promise<FolderSummary> {
  let songs = 0;
  const foldersWithSongs = new Set<string>();
  const byType: Record<string, number> = {};

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // No permission, or the folder vanished mid-scan.
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const ext = extname(entry.name).toLowerCase();
        if (AUDIO_EXTENSIONS.has(ext)) {
          songs++;
          foldersWithSongs.add(dir);
          byType[ext.slice(1)] = (byType[ext.slice(1)] ?? 0) + 1;
        }
      }
    }
  }

  await walk(root);
  return {
    songs,
    subfolders: [...foldersWithSongs].filter((d) => d !== root).length,
    inMainFolder: foldersWithSongs.has(root),
    byType,
  };
}
