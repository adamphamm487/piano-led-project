/**
 * Hears piano notes in a microphone spectrum.
 *
 * Telling every note apart in a chord from one mic is unreliable, so this
 * answers an easier question: "was one of THESE notes just struck?" The app
 * knows which notes it's waiting for (wait mode), and passes them as `watched`.
 *
 * For each key it measures the energy at the note's harmonics. A note counts as
 * struck when that energy jumps (an attack), is well above the background, and
 * isn't better explained by a lower note whose overtones land on the same
 * frequencies (an octave or a twelfth below).
 */

const FIRST_KEY = 21; // A0
const LAST_KEY = 108; // C8
const HARMONIC_WEIGHTS = [1, 1, 0.8, 0.7, 0.6];
/** Below A2 a piano's fundamental is often quieter than its overtones. */
const WEAK_FUNDAMENTAL_BELOW = 45;

/** How far back to look for the level before an attack (seconds). */
const RISE_LOOKBACK_FROM = 0.25;
const RISE_LOOKBACK_TO = 0.04;
/** After an attack, the same key can't attack again for this long. */
const REFRACTORY = 0.3;
/** An attack must last this long, so the click of a hammer strike isn't a note. */
const CONFIRM = 0.03;
/** An attack heard before its note was expected still counts for this long. */
const ONSET_FRESH = 0.3;

export const frequencyOf = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

interface KeyState {
  floor: number;
  /** Recent levels: v = all harmonics, f = the fundamental alone. */
  history: { t: number; v: number; f: number }[];
  /** When the current attack was first seen (not yet confirmed), or null. */
  attackSince: number | null;
  lastOnset: number;
  consumed: boolean;
}

export class NoteDetector {
  /** 0 (only loud, clear notes) .. 1 (quiet notes, more false hits). */
  sensitivity = 0.5;

  private binHz: number;
  private fftSize: number;
  private keys: KeyState[] = [];

  /**
   * @param sampleRate audio sample rate (Hz)
   * @param fftSize FFT length; the spectrum passed to process() has fftSize/2 bins
   */
  constructor(sampleRate: number, fftSize: number) {
    this.fftSize = fftSize;
    this.binHz = sampleRate / fftSize;
    for (let p = 0; p <= LAST_KEY; p++) {
      this.keys.push({ floor: NaN, history: [], attackSince: null, lastOnset: -Infinity, consumed: true });
    }
  }

  /**
   * Feed one spectrum (linear magnitudes). Returns the watched keys that were
   * just struck. Call it regularly (every animation frame is fine).
   * @param now time in seconds
   */
  process(spectrum: Float32Array, now: number, watched: Iterable<number>): number[] {
    const watchSet = new Set(watched);
    const s = this.sensitivity;
    const floorRatio = lerp(16, 3, s); // above the background noise of this key
    const riseRatio = lerp(4, 1.7, s); // jump from just before
    const gate = 10 ** (lerp(-50, -80, s) / 20); // absolute minimum (Web Audio dB scale)

    const levels: number[] = [];
    for (let p = FIRST_KEY; p <= LAST_KEY; p++) levels[p] = this.salience(spectrum, p);

    const onsets: number[] = [];
    for (let p = FIRST_KEY; p <= LAST_KEY; p++) {
      const key = this.keys[p];
      const v = levels[p];
      const f = this.fundamentalLevel(spectrum, p);

      // Background level per key: follows quiet quickly, loud only slowly.
      if (Number.isNaN(key.floor)) key.floor = v;
      else key.floor += (v - key.floor) * (v < key.floor ? 0.2 : 0.003);

      let before = Infinity;
      let fundamentalBefore = Infinity;
      for (const h of key.history) {
        if (h.t < now - RISE_LOOKBACK_FROM || h.t > now - RISE_LOOKBACK_TO) continue;
        before = Math.min(before, h.v);
        fundamentalBefore = Math.min(fundamentalBefore, h.f);
      }
      key.history.push({ t: now, v, f });
      while (key.history.length && key.history[0].t < now - RISE_LOOKBACK_FROM) key.history.shift();

      const attack =
        v > gate &&
        v > key.floor * floorRatio &&
        before !== Infinity &&
        v > before * riseRatio &&
        f > fundamentalBefore * riseRatio && // the note's own fundamental attacked, not just shared overtones
        now - key.lastOnset > REFRACTORY &&
        this.fundamentalPresent(spectrum, p) &&
        !this.explainedByLowerNote(spectrum, p, watchSet);

      if (!attack) key.attackSince = null;
      else if (key.attackSince === null) key.attackSince = now;
      else if (now - key.attackSince >= CONFIRM - 1e-6) {
        key.attackSince = null;
        key.lastOnset = now;
        key.consumed = false;
      }
      if (watchSet.has(p) && !key.consumed && now - key.lastOnset <= ONSET_FRESH) {
        key.consumed = true;
        onsets.push(p);
      }
    }
    return onsets;
  }

  /** Weighted energy at the note's first harmonics. */
  private salience(spectrum: Float32Array, pitch: number): number {
    const f0 = frequencyOf(pitch);
    let sum = 0;
    HARMONIC_WEIGHTS.forEach((w, i) => (sum += w * this.peak(spectrum, f0 * (i + 1))));
    return sum;
  }

  /** Level of the fundamental (for bass notes, plus the 2nd harmonic). */
  private fundamentalLevel(spectrum: Float32Array, pitch: number): number {
    const f0 = frequencyOf(pitch);
    const level = this.peak(spectrum, f0);
    return pitch < WEAK_FUNDAMENTAL_BELOW ? level + this.peak(spectrum, 2 * f0) : level;
  }

  /**
   * The note's own fundamental must be a real part of the sound, not just
   * overtones of other notes that happen to coincide (C4's 3rd harmonic is G5,
   * which is also G4's 2nd). Bass notes have weak fundamentals, so for those the
   * 2nd harmonic may stand in.
   */
  private fundamentalPresent(spectrum: Float32Array, pitch: number): boolean {
    const f0 = frequencyOf(pitch);
    const peaks = HARMONIC_WEIGHTS.map((_, i) => this.peak(spectrum, f0 * (i + 1)));
    const strongest = Math.max(...peaks);
    if (pitch < WEAK_FUNDAMENTAL_BELOW) return peaks[0] + peaks[1] >= 0.35 * strongest;
    return peaks[0] >= 0.25 * strongest;
  }

  /**
   * True if the energy looks like a note an octave (or a twelfth) lower: those
   * notes also have energy halfway (or a third of the way) between our harmonics.
   */
  private explainedByLowerNote(spectrum: Float32Array, pitch: number, watched: Set<number>): boolean {
    const f0 = frequencyOf(pitch);
    const own = (this.peak(spectrum, f0) + this.peak(spectrum, 2 * f0) + this.peak(spectrum, 3 * f0)) / 3;

    // Frequencies the other expected notes sound at. Energy there is explained
    // by them (e.g. in a C–E–G chord, C4 sits at 2/3 of G4's frequency).
    const others: number[] = [];
    for (const w of watched) {
      if (w === pitch) continue;
      for (let h = 1; h <= HARMONIC_WEIGHTS.length; h++) others.push(frequencyOf(w) * h);
    }
    const explained = (f: number) => others.some((o) => Math.abs(Math.log2(f / o)) < 0.5 / 12);

    const lowerNoteLikely = (lower: number, ratios: number[]) => {
      if (lower < FIRST_KEY || watched.has(lower)) return false;
      const points = ratios.map((r) => r * f0).filter((f) => !explained(f));
      if (points.length === 0) return false;
      const sub = points.reduce((sum, f) => sum + this.peak(spectrum, f), 0) / points.length;
      return sub > 0.6 * own;
    };
    // An octave below has harmonics at 0.5, 1.5, 2.5 x f0; a twelfth below at 1/3, 2/3, 4/3 x f0.
    return lowerNoteLikely(pitch - 12, [0.5, 1.5, 2.5]) || lowerNoteLikely(pitch - 19, [1 / 3, 2 / 3, 4 / 3]);
  }

  /**
   * Height of the spectral peak within a quarter tone of `freq`. Only real peaks
   * count: the slope of a neighbouring note's peak (a semitone away) is ignored.
   */
  private peak(spectrum: Float32Array, freq: number): number {
    const lo = Math.max(1, Math.round((freq * 2 ** (-0.5 / 12)) / this.binHz));
    const hi = Math.min(this.fftSize / 2 - 2, Math.round((freq * 2 ** (0.5 / 12)) / this.binHz));
    let max = 0;
    for (let b = lo; b <= hi; b++) {
      const v = spectrum[b];
      if (v > max && v >= spectrum[b - 1] && v >= spectrum[b + 1]) max = v;
    }
    return max;
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.min(1, Math.max(0, t));
