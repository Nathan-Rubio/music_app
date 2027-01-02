import { File, FileMode } from 'expo-file-system';

/** `time` is in seconds, null when the lyrics have no times. */
export type LyricLine = { time: number | null; text: string };
export type Lyrics = { synced: boolean; lines: LyricLine[] };

/** Reads `length` bytes of the file at `offset`. */
type ReadAt = (offset: number, length: number) => Uint8Array;

/** The lyrics saved inside an MP3 (the desktop app puts them there), or null if it has none. */
export function readLyrics(uri: string): Lyrics | null {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    const text = findLyricsText((offset, length) => {
      handle.offset = offset;
      return handle.readBytesSync(length);
    });
    return text ? parseLyrics(text) : null;
  } finally {
    handle.close();
  }
}

/** LRC text ("[00:12.34]line") becomes timed lines; any other text is kept as it is. */
export function parseLyrics(text: string): Lyrics | null {
  const timed: { time: number; text: string }[] = [];
  const plain: LyricLine[] = [];
  for (const line of text.split(/\r\n?|\n/)) {
    const times = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    const words = line.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim();
    if (times.length === 0) plain.push({ time: null, text: line.trim() });
    // A repeated line can have several times.
    for (const [, min, sec, fraction] of times) {
      timed.push({ time: Number(min) * 60 + Number(sec) + Number(`0.${fraction ?? 0}`), text: words });
    }
  }
  if (timed.length > 0) return { synced: true, lines: timed.sort((a, b) => a.time - b.time) };
  return plain.some((l) => l.text) ? { synced: false, lines: plain } : null;
}

/** The line being sung at `seconds`, or -1 before the first one. */
export function lineAt(lines: LyricLine[], seconds: number): number {
  let index = -1;
  while (index + 1 < lines.length && (lines[index + 1].time ?? Infinity) <= seconds) index++;
  return index;
}

/**
 * Walks through the ID3v2 tag at the start of the file, jumping over everything else
 * (such as the cover), and returns the text of its lyrics frame.
 */
export function findLyricsText(readAt: ReadAt): string | null {
  const header = readAt(0, 10);
  if (header.length < 10 || latin1(header.subarray(0, 3)) !== 'ID3') return null;
  const version = header[3];
  if (version !== 3 && version !== 4) return null;
  let end = 10 + syncsafe(header, 6);
  if (version === 3 && header[5] & 0x80) {
    // The whole tag is escaped, which shifts everything in it: unescape it first.
    const tag = unescape(readAt(10, end - 10));
    readAt = (offset, length) => tag.subarray(offset - 10, offset - 10 + length);
    end = 10 + tag.length;
  }
  let at = 10;
  if (header[5] & 0x40) {
    const size = readAt(10, 4);
    at += version === 4 ? syncsafe(size, 0) : 4 + uint32(size, 0);
  }

  while (at + 10 <= end) {
    const frame = readAt(at, 10);
    if (frame.length < 10 || frame[0] === 0) return null; // Padding: no more frames.
    const size = version === 4 ? syncsafe(frame, 4) : uint32(frame, 4);
    if (latin1(frame.subarray(0, 4)) === 'USLT' && size > 0 && at + 10 + size <= end) {
      const packed = version === 4 ? (frame[9] & 0x0c) !== 0 : (frame[9] & 0xc0) !== 0;
      if (!packed) {
        let data = readAt(at + 10, size);
        if (version === 4 && frame[9] & 0x01) data = data.subarray(4); // Length of the unescaped data.
        if (version === 4 && frame[9] & 0x02) data = unescape(data);
        const text = lyricsFrameText(data);
        if (text) return text;
      }
    }
    at += 10 + size;
  }
  return null;
}

/** Encoding (1 byte), language (3), a description ending in zero, then the lyrics. */
function lyricsFrameText(data: Uint8Array): string {
  const encoding = data[0];
  const wide = encoding === 1 || encoding === 2;
  let start = 4;
  if (wide) {
    while (start + 1 < data.length && (data[start] !== 0 || data[start + 1] !== 0)) start += 2;
    start += 2;
  } else {
    while (start < data.length && data[start] !== 0) start++;
    start += 1;
  }
  const body = data.subarray(start);
  const text = wide ? utf16(body, encoding === 2) : encoding === 3 ? new TextDecoder().decode(body) : latin1(body);
  return text.replace(/^\uFEFF|\0+$/g, '').trim();
}

/** ID3 puts a zero after some 0xFF bytes so that old players don't mistake them for sound. */
function unescape(data: Uint8Array): Uint8Array {
  return data.filter((byte, i) => !(byte === 0 && data[i - 1] === 0xff));
}

function latin1(data: Uint8Array): string {
  let text = '';
  for (const byte of data) text += String.fromCharCode(byte);
  return text;
}

function utf16(data: Uint8Array, bigEndian: boolean): string {
  if (data[0] === 0xfe && data[1] === 0xff) bigEndian = true;
  let text = '';
  for (let i = 0; i + 1 < data.length; i += 2) {
    text += String.fromCharCode(bigEndian ? (data[i] << 8) | data[i + 1] : data[i] | (data[i + 1] << 8));
  }
  return text;
}

const syncsafe = (b: Uint8Array, i: number) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
const uint32 = (b: Uint8Array, i: number) => b[i] * 0x1000000 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
