/** Sound effects applied while playing. The music files are never changed. */
export type Effects = {
  /** 1 = normal speed. */
  speed: number;
  /** When true, slowing down also deepens the sound (and speeding up raises it). */
  pitchFollowsSpeed: boolean;
  /** 0 = off, 1 = strongest. */
  reverb: number;
  bass: number;
};

export const NO_EFFECTS: Effects = { speed: 1, pitchFollowsSpeed: true, reverb: 0, bass: 0 };

export const EFFECT_PRESETS: { label: string; effects: Effects }[] = [
  { label: 'Normal', effects: NO_EFFECTS },
  { label: 'Slowed + reverb', effects: { speed: 0.85, pitchFollowsSpeed: true, reverb: 0.45, bass: 0.2 } },
  { label: 'Sped up', effects: { speed: 1.25, pitchFollowsSpeed: true, reverb: 0, bass: 0 } },
  { label: 'Bass', effects: { speed: 1, pitchFollowsSpeed: true, reverb: 0, bass: 0.7 } },
];

const MIN_SPEED = 0.5;
const MAX_SPEED = 2;

export function effectsActive(e: Effects): boolean {
  return e.speed !== 1 || e.reverb > 0 || e.bass > 0;
}

export function sameSound(a: Effects, b: Effects): boolean {
  return (
    a.speed === b.speed &&
    a.reverb === b.reverb &&
    a.bass === b.bass &&
    // The pitch switch makes no difference at normal speed.
    (a.speed === 1 || a.pitchFollowsSpeed === b.pitchFollowsSpeed)
  );
}

export function pitchOf(e: Effects): number {
  return e.pitchFollowsSpeed ? e.speed : 1;
}

/** Position on the pad (0–1 from the left, 0–1 from the bottom) to speed and reverb. */
export function padToEffects(x: number, y: number): Pick<Effects, 'speed' | 'reverb'> {
  const cx = clamp(x, 0, 1);
  const cy = clamp(y, 0, 1);
  // Normal speed is in the middle: half speed on the left edge, double on the right.
  // Near the middle and the bottom it snaps, so "normal" is easy to find.
  const speed = Math.abs(cx - 0.5) < 0.03 ? 1 : round(2 ** (2 * cx - 1));
  const reverb = cy < 0.04 ? 0 : round(cy);
  return { speed, reverb };
}

export function effectsToPad(e: Pick<Effects, 'speed' | 'reverb'>): { x: number; y: number } {
  return { x: clamp((Math.log2(e.speed) + 1) / 2, 0, 1), y: clamp(e.reverb, 0, 1) };
}

/** Reads saved effects, falling back to normal for anything missing or invalid. */
export function parseEffects(json: string | null): Effects {
  if (!json) return NO_EFFECTS;
  try {
    const saved = JSON.parse(json) as Partial<Effects> | null;
    const number = (v: unknown, min: number, max: number, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;
    return {
      speed: number(saved?.speed, MIN_SPEED, MAX_SPEED, 1),
      pitchFollowsSpeed: saved?.pitchFollowsSpeed !== false,
      reverb: number(saved?.reverb, 0, 1, 0),
      bass: number(saved?.bass, 0, 1, 0),
    };
  } catch {
    return NO_EFFECTS;
  }
}

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function round(v: number) {
  return Math.round(v * 100) / 100;
}
