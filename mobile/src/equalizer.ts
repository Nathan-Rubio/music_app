/** Equalizer: decibels per band, -12 to 12. The bands match `BAND_HZ` in EffectsEngine.java. */
export type Equalizer = number[];

export const EQ_BANDS = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '12 kHz'];
export const EQ_MAX_DB = 12;
export const FLAT_EQ: Equalizer = [0, 0, 0, 0, 0];

export const EQ_PRESETS: { label: string; bands: Equalizer }[] = [
  { label: 'Flat', bands: FLAT_EQ },
  { label: 'Deep + bright', bands: [5, 2, -2, 2, 5] },
  { label: 'Vocal', bands: [-3, -1, 3, 4, 1] },
  { label: 'Warm', bands: [3, 3, 0, -2, -3] },
  { label: 'Bright', bands: [-1, 0, 1, 4, 6] },
];

export function sameEq(a: Equalizer, b: Equalizer): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function eqActive(eq: Equalizer): boolean {
  return eq.some((v) => v !== 0);
}

/** 3 to "+3 dB" */
export function formatDb(db: number): string {
  return `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db)} dB`;
}

/** Reads a saved equalizer, or flat if it's missing or invalid. */
export function parseEq(json: string | null): Equalizer {
  try {
    const saved: unknown = json ? JSON.parse(json) : null;
    if (!Array.isArray(saved) || saved.length !== EQ_BANDS.length) return FLAT_EQ;
    if (!saved.every((v) => typeof v === 'number' && Number.isFinite(v))) return FLAT_EQ;
    return saved.map((v: number) => Math.min(EQ_MAX_DB, Math.max(-EQ_MAX_DB, v)));
  } catch {
    return FLAT_EQ;
  }
}
