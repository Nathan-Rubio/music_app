import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { MusicBrainzIds, Suggestion } from '../shared/api';

/**
 * Identifying songs by their sound:
 * 1. fpcalc (Chromaprint) makes an audio fingerprint of the file.
 * 2. AcoustID finds the MusicBrainz recording with that fingerprint.
 * 3. MusicBrainz lists the releases of that recording; the original album (or EP, or single)
 *    is picked over compilations, live albums and the like.
 * 4. The Cover Art Archive gives that release's front cover.
 *
 * No electron import here, so this can be tested with plain Node.js.
 */

const USER_AGENT = 'OfflineMusicDesktop/0.1 (personal music tagger)';
/** MusicBrainz's "Various Artists": its releases are compilations. */
const VARIOUS_ARTISTS = '89ad4ac3-39f7-470e-963a-56509c546377';

/** A suggestion is "sure" only above this AcoustID score and within this length difference. */
const SURE_SCORE = 0.85;
const SURE_LENGTH_DIFF_SEC = 7;

// ── fpcalc ──────────────────────────────────────────────────────────────────

/**
 * Where fpcalc.exe is: next to the app (desktop/resources/fpcalc.exe), in MusicBrainz Picard's
 * folder (Picard ships it), or on the PATH. null if it's nowhere.
 */
export function findFpcalc(appFolder: string): string | null {
  const exe = process.platform === 'win32' ? 'fpcalc.exe' : 'fpcalc';
  const candidates = [
    join(appFolder, 'resources', exe),
    join(process.resourcesPath ?? appFolder, exe),
    ...(process.platform === 'win32'
      ? [
          join(process.env.ProgramFiles ?? 'C:\\Program Files', 'MusicBrainz Picard', '_internal', exe),
          join(process.env.ProgramFiles ?? 'C:\\Program Files', 'MusicBrainz Picard', exe),
          join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'MusicBrainz Picard', exe),
          join(process.env.LOCALAPPDATA ?? '', 'Programs', 'MusicBrainz Picard', '_internal', exe),
        ]
      : []),
    ...(process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':').filter(Boolean).map((dir) => join(dir, exe)),
  ];
  return candidates.find((path) => existsSync(path)) ?? null;
}

export type Fingerprint = { duration: number; fingerprint: string };

export function fingerprint(fpcalc: string, path: string): Promise<Fingerprint> {
  return new Promise((resolve, reject) => {
    execFile(fpcalc, ['-json', path], { timeout: 60_000, windowsHide: true }, (error, stdout) => {
      if (error) return reject(new Error("Couldn't read the audio of this file."));
      try {
        const { duration, fingerprint } = JSON.parse(stdout) as Fingerprint;
        if (!fingerprint) throw new Error();
        resolve({ duration, fingerprint });
      } catch {
        reject(new Error("Couldn't read the audio of this file."));
      }
    });
  });
}

// ── Polite web requests ─────────────────────────────────────────────────────

/** Spaces requests to one service: MusicBrainz allows 1 per second, AcoustID 3. */
class Throttle {
  private next = 0;
  private readonly gapMs: number;
  constructor(gapMs: number) {
    this.gapMs = gapMs;
  }
  async wait(): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.gapMs;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }
}

const musicBrainz = new Throttle(1100);
const acoustId = new Throttle(400);

export class BadKeyError extends Error {}

/** fetch with retries for busy servers (MusicBrainz often answers 503). 404 gives null. */
async function request(url: string, throttle: Throttle, init: RequestInit = {}): Promise<Response | null> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 5; attempt++) {
    await throttle.wait();
    try {
      const response = await fetch(url, {
        ...init,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...init.headers },
        signal: AbortSignal.timeout(30_000),
      });
      if (response.status === 404) return null;
      if (response.ok || response.status === 400) return response;
      lastError = new Error(`The server answered ${response.status}.`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
  }
  throw new Error(
    lastError instanceof Error && lastError.message.startsWith('The server')
      ? `${lastError.message} Try again later.`
      : "Couldn't reach the internet service. Check your connection and try again.",
  );
}

// ── AcoustID ────────────────────────────────────────────────────────────────

type AcoustIdRecording = { id: string; title?: string; duration?: number; sources?: number };
type AcoustIdResult = { id: string; score: number; recordings?: AcoustIdRecording[] };

export type RecordingMatch = { recordingId: string; score: number; duration: number | null };

/** The best-matching MusicBrainz recording for a fingerprint, or null if AcoustID doesn't know the song. */
export async function lookUpFingerprint(key: string, print: Fingerprint): Promise<RecordingMatch | null> {
  const body = new URLSearchParams({
    format: 'json',
    client: key,
    duration: String(Math.round(print.duration)),
    fingerprint: print.fingerprint,
    meta: 'recordings sources',
  });
  const response = await request('https://api.acoustid.org/v2/lookup', acoustId, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = (await response?.json()) as
    | { status: 'ok'; results: AcoustIdResult[] }
    | { status: 'error'; error: { code: number; message: string } };
  if (!data) return null;
  if (data.status === 'error') {
    // 4: invalid API key (see https://acoustid.org/webservice)
    if (data.error.code === 4) throw new BadKeyError(data.error.message);
    throw new Error(`AcoustID: ${data.error.message}`);
  }

  // Results are fingerprint matches, best first; each can link several MusicBrainz recordings.
  // Pick the recording most people submitted, then the one closest in length.
  const candidates = data.results
    .filter((r) => r.score >= 0.5)
    .flatMap((r) => (r.recordings ?? []).map((rec) => ({ ...rec, score: r.score })))
    .filter((rec) => rec.title !== undefined);
  if (candidates.length === 0) return null;
  const best = Math.max(...candidates.map((c) => c.score));
  candidates.sort(
    (a, b) =>
      Number(b.score >= best - 0.02) - Number(a.score >= best - 0.02) ||
      (b.sources ?? 0) - (a.sources ?? 0) ||
      Math.abs((a.duration ?? 1e9) - print.duration) - Math.abs((b.duration ?? 1e9) - print.duration),
  );
  return { recordingId: candidates[0].id, score: candidates[0].score, duration: candidates[0].duration ?? null };
}

// ── MusicBrainz ─────────────────────────────────────────────────────────────

type Credit = { name: string; joinphrase?: string; artist: { id: string } };
type MbTrack = { id: string; position: number; length?: number };
type MbRelease = {
  id: string;
  title: string;
  status?: string;
  date?: string;
  country?: string;
  'artist-credit'?: Credit[];
  'release-group': {
    id: string;
    'primary-type'?: string | null;
    'secondary-types'?: string[];
    'first-release-date'?: string;
  };
  media?: { position: number; 'track-count': number; tracks?: MbTrack[] }[];
};
type MbRecording = { id: string; title: string; length?: number; 'artist-credit'?: Credit[]; releases?: MbRelease[] };

const creditName = (credits: Credit[] = []) => credits.map((c) => c.name + (c.joinphrase ?? '')).join('');
const year = (date?: string) => (date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : null);

/**
 * How "original" a release is: studio album first, then EP, then single, then anything else
 * (compilations, soundtracks, live albums, remixes). Within a kind, the earliest release wins.
 */
function originality(release: MbRelease): [number, string, string] {
  const group = release['release-group'];
  const plain = (group['secondary-types'] ?? []).length === 0;
  const kind = group['primary-type'];
  const tier = plain && kind === 'Album' ? 0 : plain && kind === 'EP' ? 1 : plain && kind === 'Single' ? 2 : 3;
  return [tier, group['first-release-date'] || '9999', release.date || '9999'];
}

function compareReleases(a: MbRelease, b: MbRelease): number {
  const [ta, ga, da] = originality(a);
  const [tb, gb, db] = originality(b);
  return ta - tb || ga.localeCompare(gb) || da.localeCompare(db);
}

export type Release = {
  suggestion: Omit<Suggestion, 'score' | 'sure' | 'doubt' | 'hasCover' | 'source' | 'musicbrainz'> & {
    musicbrainz: MusicBrainzIds;
  };
  lengthSec: number | null;
};

/** The recording's details and its original release, or null if MusicBrainz doesn't have it. */
export async function lookUpRecording(recordingId: string): Promise<Release | null> {
  const url = (official: boolean) =>
    `https://musicbrainz.org/ws/2/recording/${recordingId}?fmt=json&inc=releases+release-groups+artist-credits+media${official ? '&status=official' : ''}`;
  const response = (await request(url(true), musicBrainz)) ?? null;
  if (!response) return null;
  let recording = (await response.json()) as MbRecording;
  if (!recording.releases?.length) {
    // Only bootlegs or promos: better than nothing.
    const any = await request(url(false), musicBrainz);
    if (any) recording = (await any.json()) as MbRecording;
  }
  const releases = [...(recording.releases ?? [])].sort(compareReleases);
  const release = releases[0];
  const artist = creditName(recording['artist-credit']);
  const artistIds = (recording['artist-credit'] ?? []).map((c) => c.artist.id);

  if (!release) {
    // A recording on no release: title and artist are still worth having.
    return {
      lengthSec: recording.length ? recording.length / 1000 : null,
      suggestion: {
        title: recording.title,
        artist,
        album: '',
        albumArtist: '',
        trackNumber: null,
        trackTotal: null,
        discNumber: null,
        year: null,
        compilation: false,
        releaseType: '',
        musicbrainz: { recordingId, releaseId: '', releaseGroupId: '', releaseTrackId: null, artistIds, albumArtistIds: [] },
      },
    };
  }

  const group = release['release-group'];
  const medium = release.media?.find((m) => m.tracks?.length);
  const track = medium?.tracks?.[0];
  const albumArtistIds = (release['artist-credit'] ?? []).map((c) => c.artist.id);
  const ids: MusicBrainzIds = {
    recordingId,
    releaseId: release.id,
    releaseGroupId: group.id,
    releaseTrackId: track?.id ?? null,
    artistIds,
    albumArtistIds,
  };
  return {
    lengthSec: (track?.length ?? recording.length ?? 0) / 1000 || null,
    suggestion: {
      title: recording.title,
      artist,
      album: release.title,
      albumArtist: creditName(release['artist-credit']) || artist,
      trackNumber: track?.position ?? null,
      trackTotal: medium?.['track-count'] ?? null,
      discNumber: medium && medium.position > 1 ? medium.position : null,
      year: year(group['first-release-date']) ?? year(release.date),
      compilation: albumArtistIds.includes(VARIOUS_ARTISTS),
      releaseType: [group['primary-type'], ...(group['secondary-types'] ?? [])].filter(Boolean).join(' · '),
      musicbrainz: ids,
    },
  };
}

// ── Cover Art Archive ───────────────────────────────────────────────────────

const coverArt = new Throttle(300);

/** The front cover (500 px) of the release, or of another release of the same album. */
export async function fetchCover(ids: Pick<MusicBrainzIds, 'releaseId' | 'releaseGroupId'>): Promise<Uint8Array | null> {
  if (!ids.releaseId) return null;
  const urls = [`https://coverartarchive.org/release/${ids.releaseId}/front-500`];
  if (ids.releaseGroupId) urls.push(`https://coverartarchive.org/release-group/${ids.releaseGroupId}/front-500`);
  for (const url of urls) {
    const response = await request(url, coverArt, { headers: { Accept: 'image/*' } }).catch(() => null);
    if (response?.ok) return new Uint8Array(await response.arrayBuffer());
  }
  return null;
}

/** The album (release group) a release belongs to, to find a cover from another edition. */
export async function releaseGroupOf(releaseId: string): Promise<string | null> {
  const response = await request(
    `https://musicbrainz.org/ws/2/release/${releaseId}?fmt=json&inc=release-groups`,
    musicBrainz,
  ).catch(() => null);
  if (!response?.ok) return null;
  const release = (await response.json()) as { 'release-group'?: { id?: string } };
  return release['release-group']?.id ?? null;
}

// ── All together ────────────────────────────────────────────────────────────

export type Found = { suggestion: Suggestion; cover: Uint8Array | null };

/** Identifies one file. null when AcoustID or MusicBrainz don't know it. */
export async function identifyFile(fpcalc: string, key: string, path: string): Promise<Found | null> {
  const print = await fingerprint(fpcalc, path);
  const match = await lookUpFingerprint(key, print);
  if (!match) return null;
  const release = await lookUpRecording(match.recordingId);
  if (!release) return null;
  const cover = await fetchCover(release.suggestion.musicbrainz);

  const doubts: string[] = [];
  if (match.score < SURE_SCORE) doubts.push(`the sound matched only ${Math.round(match.score * 100)}%`);
  const length = release.lengthSec ?? match.duration;
  if (length && Math.abs(length - print.duration) > SURE_LENGTH_DIFF_SEC) {
    doubts.push(`your file is ${formatDiff(print.duration - length)} than the release`);
  }
  if (!release.suggestion.album) doubts.push('MusicBrainz has no album for it');
  return {
    cover,
    suggestion: {
      ...release.suggestion,
      source: 'acoustid',
      score: match.score,
      hasCover: cover !== null,
      sure: doubts.length === 0,
      doubt: doubts.length ? doubts.join('; ') : null,
    },
  };
}

function formatDiff(seconds: number): string {
  const s = Math.round(Math.abs(seconds));
  const text = s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} s`;
  return `${text} ${seconds > 0 ? 'longer' : 'shorter'}`;
}
