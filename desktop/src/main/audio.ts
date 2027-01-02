import { open, stat } from 'node:fs/promises';
import { extname } from 'node:path';

const TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
};
const CHUNK = 256 * 1024;

/**
 * The song that is playing, kept in memory. The file isn't held open, so its tags can be
 * edited while it plays, and the player doesn't notice that the file changed.
 */
let loaded: { key: string; data: Buffer } | null = null;

async function load(path: string, key: string): Promise<Buffer> {
  if (loaded?.key === key) return loaded.data;
  const { size } = await stat(path);
  const data = Buffer.alloc(size);
  const file = await open(path, 'r');
  try {
    let read = 0;
    while (read < size) {
      const { bytesRead } = await file.read(data, read, size - read, read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    loaded = { key, data: data.subarray(0, read) };
  } finally {
    await file.close();
  }
  return loaded.data;
}

/** Answers the player's request for a song, or for the part of it that it asks for when seeking. */
export async function serveAudio(path: string, key: string, range: string | null): Promise<Response> {
  let data: Buffer;
  try {
    data = await load(path, key);
  } catch {
    return new Response(null, { status: 404 });
  }
  const total = data.length;
  const asked = range?.match(/^bytes=(\d+)-(\d*)$/);
  const start = asked ? Number(asked[1]) : 0;
  const end = asked?.[2] ? Math.min(Number(asked[2]), total - 1) : total - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${total}` } });

  // In pieces, so that seeking in an hour-long mix doesn't send all of it each time.
  let at = start;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = Math.min(at + CHUNK, end + 1);
      controller.enqueue(new Uint8Array(data.subarray(at, next)));
      at = next;
      if (at > end) controller.close();
    },
  });
  return new Response(body, {
    status: asked ? 206 : 200,
    headers: {
      'content-type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
      'content-length': String(end - start + 1),
      'accept-ranges': 'bytes',
      ...(asked && { 'content-range': `bytes ${start}-${end}/${total}` }),
    },
  });
}
