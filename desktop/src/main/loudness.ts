import { open } from 'node:fs/promises';
import { MPEGDecoder } from 'mpg123-decoder';

/**
 * Measuring how loud a song is, the way streaming services and ReplayGain 2 do it
 * (ITU-R BS.1770 "integrated loudness", in LUFS). Only the result is saved, as tags;
 * the sound in the file is never changed.
 *
 * No electron import here, so this can be tested with plain Node.js.
 */

/** ReplayGain 2 aims for this loudness. The phone app then adds 4 dB for its own, louder level. */
const REFERENCE_LUFS = -18;

/** How much of the file is decoded at a time, so an hour-long mix doesn't fill the memory. */
const CHUNK_BYTES = 64 * 1024;

export type Loudness = {
  /** Volume change that brings the song to the reference level. */
  gainDb: number;
  /** The highest sample, where 1 is full scale. MP3s can go a little above 1. */
  peak: number;
};

type Coefficients = [b0: number, b1: number, b2: number, a1: number, a2: number];

/** The two "K-weighting" filters, which make the meter hear roughly like an ear does, for any sample rate. */
function kWeighting(sampleRate: number): [Coefficients, Coefficients] {
  // High shelf: +4 dB for the treble (the effect of the head).
  let k = Math.tan((Math.PI * 1681.974450955533) / sampleRate);
  let q = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf: Coefficients = [
    (vh + (vb * k) / q + k * k) / a0,
    (2 * (k * k - vh)) / a0,
    (vh - (vb * k) / q + k * k) / a0,
    (2 * (k * k - 1)) / a0,
    (1 - k / q + k * k) / a0,
  ];
  // High pass: less weight for the deepest bass.
  k = Math.tan((Math.PI * 38.13547087602444) / sampleRate);
  q = 0.5003270373238773;
  a0 = 1 + k / q + k * k;
  return [shelf, [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]];
}

/** Takes stereo sound piece by piece and gives its loudness at the end. */
export class LoudnessMeter {
  private readonly shelf: Coefficients;
  private readonly highPass: Coefficients;
  /** Filter memory: two values for each filter of each channel. */
  private readonly state = [new Float64Array(4), new Float64Array(4)];
  private readonly stepLength: number;
  private stepFilled = 0;
  private stepEnergy = 0;
  /** Energy of each 100 ms; loudness is measured over 400 ms blocks that start every 100 ms. */
  private readonly steps: number[] = [];
  private peak = 0;

  constructor(sampleRate: number) {
    [this.shelf, this.highPass] = kWeighting(sampleRate);
    this.stepLength = Math.round(sampleRate / 10);
  }

  add(left: Float32Array, right: Float32Array): void {
    let at = 0;
    while (at < left.length) {
      const end = Math.min(left.length, at + this.stepLength - this.stepFilled);
      this.stepEnergy += this.filter(left, at, end, this.state[0]) + this.filter(right, at, end, this.state[1]);
      this.stepFilled += end - at;
      at = end;
      if (this.stepFilled === this.stepLength) {
        this.steps.push(this.stepEnergy / this.stepLength);
        this.stepEnergy = 0;
        this.stepFilled = 0;
      }
    }
  }

  /** Runs one channel through both filters; returns the sum of the squared result. */
  private filter(samples: Float32Array, start: number, end: number, state: Float64Array): number {
    const [b0, b1, b2, a1, a2] = this.shelf;
    const [c0, c1, c2, d1, d2] = this.highPass;
    let [s1, s2, h1, h2] = state;
    let energy = 0;
    let peak = this.peak;
    for (let i = start; i < end; i++) {
      const x = samples[i];
      if (x > peak) peak = x;
      else if (-x > peak) peak = -x;
      const y = b0 * x + s1;
      s1 = b1 * x - a1 * y + s2;
      s2 = b2 * x - a2 * y;
      const z = c0 * y + h1;
      h1 = c1 * y - d1 * z + h2;
      h2 = c2 * y - d2 * z;
      energy += z * z;
    }
    state[0] = s1;
    state[1] = s2;
    state[2] = h1;
    state[3] = h2;
    this.peak = peak;
    return energy;
  }

  /** null if the song is silent or shorter than 0.4 seconds. */
  result(): Loudness | null {
    const blocks: number[] = [];
    for (let i = 3; i < this.steps.length; i++) {
      blocks.push((this.steps[i - 3] + this.steps[i - 2] + this.steps[i - 1] + this.steps[i]) / 4);
    }
    const energyAt = (lufs: number) => 10 ** ((lufs + 0.691) / 10);
    const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
    // Silence doesn't count, and neither do parts far quieter than the rest (long intros, fade-outs).
    const audible = blocks.filter((energy) => energy > energyAt(-70));
    if (audible.length === 0) return null;
    const threshold = mean(audible) / 10;
    const lufs = -0.691 + 10 * Math.log10(mean(audible.filter((energy) => energy > threshold)));
    return { gainDb: REFERENCE_LUFS - lufs, peak: this.peak };
  }
}

/** Decodes an MP3 and measures it. null if there is nothing to hear in it. */
export async function measureMp3(path: string): Promise<Loudness | null> {
  const decoder = new MPEGDecoder();
  await decoder.ready;
  const file = await open(path, 'r');
  try {
    let meter: LoudnessMeter | null = null;
    let meterRate = 0;
    const buffer = new Uint8Array(CHUNK_BYTES);
    for (;;) {
      const { bytesRead } = await file.read(buffer, 0, CHUNK_BYTES);
      if (bytesRead === 0) break;
      const { channelData, samplesDecoded, sampleRate } = decoder.decode(buffer.subarray(0, bytesRead));
      if (samplesDecoded === 0) continue;
      if (!meter) {
        meter = new LoudnessMeter(sampleRate);
        meterRate = sampleRate;
      } else if (sampleRate !== meterRate) {
        throw new Error('The sample rate changes inside this file.');
      }
      // A mono song comes out of both speakers, so it's measured as two equal channels.
      meter.add(channelData[0], channelData[1] ?? channelData[0]);
    }
    if (!meter) throw new Error('No MP3 sound was found in this file.');
    return meter.result();
  } finally {
    await file.close();
    decoder.free();
  }
}
