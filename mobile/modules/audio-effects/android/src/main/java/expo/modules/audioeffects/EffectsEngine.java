package expo.modules.audioeffects;

/**
 * Reverb, bass boost, equalizer and volume for interleaved 16-bit audio, mono or stereo.
 *
 * Plain Java with no Android dependencies, so it can be run on a computer.
 * Amounts can change at any time from another thread; they're smoothed so that
 * dragging a control doesn't click.
 */
public final class EffectsEngine {
  // Freeverb (Jezar at Dreampoint, public domain): parallel combs into series
  // all-passes. Delays are in samples at 44.1 kHz.
  private static final int[] COMBS = {1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617};
  private static final int[] ALLPASSES = {556, 441, 341, 225};
  private static final int STEREO_SPREAD = 23;
  private static final float REVERB_INPUT_GAIN = 0.015f;

  private static final float MAX_BASS_DB = 10f;
  private static final float BASS_HZ = 110f;
  /** Centres of the equalizer bands. */
  private static final float[] BAND_HZ = {60, 230, 910, 3600, 12000};
  public static final int BANDS = BAND_HZ.length;
  public static final float MAX_BAND_DB = 12f;
  private static final double BAND_Q = 0.8;
  private static final float CEILING = 0.98f;
  /** Below this an amount counts as off. */
  private static final float OFF = 0.0005f;

  private volatile float targetReverb;
  private volatile float targetBass;
  private volatile float targetGain = 1;
  private volatile float[] targetBands = new float[BANDS];

  private final int channels;
  private final float sampleRate;
  private final Comb[][] combs = new Comb[2][COMBS.length];
  private final AllPass[][] allPasses = new AllPass[2][ALLPASSES.length];
  private final float[] preDelay;
  private int preDelayPos;

  private final float smoothing;
  private float reverb;
  private float bass;
  private float gain = 1;
  private final float[] bands = new float[BANDS];
  private final Biquad[] equalizer = new Biquad[BANDS];
  private float equalizerPreamp = 1;
  /** Volume compensation at the end of the last block, or -1 to start fresh. */
  private float lastPreamp = -1;
  private final float limiterRelease;
  private float envelope;
  private boolean idle = true;

  // Low-shelf filter for the bass, and its memory per channel.
  private float b0 = 1, b1, b2, a1, a2;
  private float filterBass;
  private final float[] z1 = new float[2];
  private final float[] z2 = new float[2];
  // One-pole high-pass on the reverb input, so the bass doesn't turn muddy.
  private float lowState;
  private final float lowCoefficient;

  public EffectsEngine(int sampleRate, int channels) {
    if (channels != 1 && channels != 2) throw new IllegalArgumentException("channels: " + channels);
    this.channels = channels;
    this.sampleRate = sampleRate;
    float scale = sampleRate / 44100f;
    for (int side = 0; side < 2; side++) {
      int spread = side * STEREO_SPREAD;
      for (int i = 0; i < COMBS.length; i++) combs[side][i] = new Comb(Math.round((COMBS[i] + spread) * scale));
      for (int i = 0; i < ALLPASSES.length; i++) allPasses[side][i] = new AllPass(Math.round((ALLPASSES[i] + spread) * scale));
    }
    for (int i = 0; i < BANDS; i++) equalizer[i] = new Biquad();
    preDelay = new float[Math.max(1, Math.round(sampleRate * 0.02f))];
    smoothing = 1f - (float) Math.exp(-1.0 / (sampleRate * 0.03));
    limiterRelease = (float) Math.exp(-1.0 / (sampleRate * 0.15));
    lowCoefficient = 1f - (float) Math.exp(-2 * Math.PI * 180 / sampleRate);
  }

  /** Both from 0 (off) to 1 (strongest). */
  public void setAmounts(float reverbAmount, float bassAmount) {
    targetReverb = clamp01(reverbAmount);
    targetBass = clamp01(bassAmount);
  }

  /** One value per band in decibels, 0 is unchanged. */
  public void setBands(float[] db) {
    float[] next = new float[BANDS];
    for (int i = 0; i < BANDS && i < db.length; i++) {
      next[i] = db[i] == db[i] ? Math.max(-MAX_BAND_DB, Math.min(MAX_BAND_DB, db[i])) : 0;
    }
    targetBands = next;
  }

  /** Volume, 1 is unchanged. `now` skips the smoothing, for when a new song starts. */
  public void setGain(float value, boolean now) {
    targetGain = value;
    if (now) gain = value;
  }

  /** Starts at the current amounts without fading in, and forgets any echo. */
  public void reset() {
    reverb = targetReverb;
    bass = targetBass;
    gain = targetGain;
    System.arraycopy(targetBands, 0, bands, 0, BANDS);
    clearMemory();
  }

  /** True when the audio can be passed through untouched. */
  public boolean isBypassed() {
    if (targetReverb != 0 || targetBass != 0 || reverb >= OFF || bass >= OFF) return false;
    if (targetGain != 1 || Math.abs(gain - 1) >= OFF) return false;
    float[] target = targetBands;
    for (int i = 0; i < BANDS; i++) if (target[i] != 0 || bands[i] != 0) return false;
    return true;
  }

  /** Processes `length` samples (all channels counted) in place. */
  public void process(short[] data, int length) {
    if (isBypassed()) {
      if (!idle) {
        reverb = 0;
        bass = 0;
        gain = 1;
        clearMemory();
      }
      return;
    }
    idle = false;

    // Short, so that filters move in steps too small to hear.
    final int block = 16 * channels;
    for (int start = 0; start < length; start += block) {
      processBlock(data, start, Math.min(length, start + block));
    }
  }

  private void processBlock(short[] data, int start, int end) {
    float reverbTarget = targetReverb;
    float bassTarget = targetBass;
    float gainTarget = targetGain;
    if (bass != filterBass) updateBassFilter(bass);
    updateEqualizer((end - start) / channels);
    // More reverb also means a bigger room (longer tail).
    float feedback = 0.76f + 0.17f * reverb;
    float damping = 0.35f;
    // Make room for the boost so the limiter only catches peaks.
    float preamp = (float) Math.pow(10, -(MAX_BASS_DB * 0.5f * bass) / 20) * equalizerPreamp;

    if (lastPreamp < 0) lastPreamp = preamp;
    float preampStep = (preamp - lastPreamp) * channels / (end - start);
    float level = lastPreamp;
    lastPreamp = preamp;

    for (int i = start; i < end; i += channels) {
      level += preampStep;
      reverb += (reverbTarget - reverb) * smoothing;
      bass += (bassTarget - bass) * smoothing;

      gain += (gainTarget - gain) * smoothing;

      float left = equalize(shelf(data[i] / 32768f, 0), 0) * level * gain;
      float right = channels == 2 ? equalize(shelf(data[i + 1] / 32768f, 1), 1) * level * gain : left;

      float input = (left + right) * REVERB_INPUT_GAIN;
      lowState += (input - lowState) * lowCoefficient;
      float delayed = preDelay[preDelayPos];
      preDelay[preDelayPos] = input - lowState;
      if (++preDelayPos == preDelay.length) preDelayPos = 0;

      float wetLeft = tank(0, delayed, feedback, damping);
      float wetRight = tank(1, delayed, feedback, damping);
      float wet = 3.2f * reverb;
      float dry = 1f - 0.45f * reverb;
      left = left * dry + wetLeft * wet;
      right = right * dry + wetRight * wet;
      if (channels == 1) left = (left + right) * 0.5f;

      float peak = channels == 2 ? Math.max(Math.abs(left), Math.abs(right)) : Math.abs(left);
      envelope = Math.max(peak, envelope * limiterRelease);
      float limit = envelope > CEILING ? CEILING / envelope : 1f;
      data[i] = toShort(left * limit);
      if (channels == 2) data[i + 1] = toShort(right * limit);
    }
  }

  private float tank(int side, float input, float feedback, float damping) {
    float out = 0;
    for (Comb comb : combs[side]) out += comb.process(input, feedback, damping);
    for (AllPass allPass : allPasses[side]) out = allPass.process(out);
    return out;
  }

  private float shelf(float x, int channel) {
    float y = b0 * x + z1[channel];
    z1[channel] = b1 * x - a1 * y + z2[channel];
    z2[channel] = b2 * x - a2 * y;
    return y;
  }

  private float equalize(float x, int channel) {
    for (Biquad band : equalizer) if (band.active) x = band.process(x, channel);
    return x;
  }

  /** Moves the bands towards their targets, once per block of `frames`. */
  private void updateEqualizer(int frames) {
    float[] target = targetBands;
    // A little slower than the other controls: these filters cover the whole range.
    float step = Math.min(1f, frames * smoothing * 0.4f);
    float highest = 0;
    for (int i = 0; i < BANDS; i++) {
      Biquad band = equalizer[i];
      if (bands[i] != target[i]) {
        bands[i] += (target[i] - bands[i]) * step;
        if (Math.abs(bands[i] - target[i]) < 0.01f) bands[i] = target[i];
        band.setPeak(BAND_HZ[i], bands[i], BAND_Q, sampleRate);
      } else if (band.db != bands[i]) {
        band.setPeak(BAND_HZ[i], bands[i], BAND_Q, sampleRate);
      }
      highest = Math.max(highest, bands[i]);
    }
    // Make room for most of the boost, so the limiter only catches peaks.
    equalizerPreamp = (float) Math.pow(10, -0.7f * highest / 20);
  }

  /** Low shelf from the Audio EQ Cookbook (slope 1). */
  private void updateBassFilter(float amount) {
    filterBass = amount;
    double a = Math.pow(10, MAX_BASS_DB * amount / 40);
    double w = 2 * Math.PI * BASS_HZ / sampleRate;
    double cos = Math.cos(w);
    double root = 2 * Math.sqrt(a) * Math.sin(w) / 2 * Math.sqrt(2);
    double a0 = (a + 1) + (a - 1) * cos + root;
    b0 = (float) (a * ((a + 1) - (a - 1) * cos + root) / a0);
    b1 = (float) (2 * a * ((a - 1) - (a + 1) * cos) / a0);
    b2 = (float) (a * ((a + 1) - (a - 1) * cos - root) / a0);
    a1 = (float) (-2 * ((a - 1) + (a + 1) * cos) / a0);
    a2 = (float) (((a + 1) + (a - 1) * cos - root) / a0);
  }

  private void clearMemory() {
    for (Comb[] side : combs) for (Comb comb : side) comb.clear();
    for (AllPass[] side : allPasses) for (AllPass allPass : side) allPass.clear();
    java.util.Arrays.fill(preDelay, 0);
    java.util.Arrays.fill(z1, 0);
    java.util.Arrays.fill(z2, 0);
    for (Biquad band : equalizer) band.clear();
    lowState = 0;
    lastPreamp = -1;
    envelope = 0;
    idle = true;
  }

  private static float clamp01(float v) {
    return v >= 0 ? Math.min(v, 1f) : 0f; // NaN becomes 0
  }

  private static short toShort(float v) {
    return (short) Math.max(-32768, Math.min(32767, Math.round(v * 32768f)));
  }

  /** Peaking filter from the Audio EQ Cookbook. */
  private static final class Biquad {
    boolean active;
    float db;
    private float b0 = 1, b1, b2, a1, a2;
    private final float[] z1 = new float[2];
    private final float[] z2 = new float[2];

    void setPeak(float hz, float db, double q, float sampleRate) {
      this.db = db;
      // A band above what this sample rate can hold is left out.
      boolean use = db != 0 && hz < sampleRate * 0.45f;
      if (!use) {
        if (active) clear();
        active = false;
        return;
      }
      active = true;
      double a = Math.pow(10, db / 40);
      double w = 2 * Math.PI * hz / sampleRate;
      double alpha = Math.sin(w) / (2 * q);
      double a0 = 1 + alpha / a;
      b0 = (float) ((1 + alpha * a) / a0);
      b1 = (float) (-2 * Math.cos(w) / a0);
      b2 = (float) ((1 - alpha * a) / a0);
      a1 = b1;
      a2 = (float) ((1 - alpha / a) / a0);
    }

    float process(float x, int channel) {
      float y = b0 * x + z1[channel];
      z1[channel] = b1 * x - a1 * y + z2[channel];
      z2[channel] = b2 * x - a2 * y;
      return y;
    }

    void clear() {
      java.util.Arrays.fill(z1, 0);
      java.util.Arrays.fill(z2, 0);
    }
  }

  private static final class Comb {
    private final float[] buffer;
    private int pos;
    private float store;

    Comb(int size) {
      buffer = new float[size];
    }

    float process(float input, float feedback, float damping) {
      float out = buffer[pos];
      store = out * (1 - damping) + store * damping;
      // Values this small are silence, and slow some processors down.
      if (Math.abs(store) < 1e-15f) store = 0;
      buffer[pos] = input + store * feedback;
      if (++pos == buffer.length) pos = 0;
      return out;
    }

    void clear() {
      java.util.Arrays.fill(buffer, 0);
      store = 0;
    }
  }

  private static final class AllPass {
    private final float[] buffer;
    private int pos;

    AllPass(int size) {
      buffer = new float[size];
    }

    float process(float input) {
      float delayed = buffer[pos];
      float stored = input + delayed * 0.5f;
      buffer[pos] = Math.abs(stored) < 1e-15f ? 0 : stored;
      if (++pos == buffer.length) pos = 0;
      return delayed - input;
    }

    void clear() {
      java.util.Arrays.fill(buffer, 0);
    }
  }
}
