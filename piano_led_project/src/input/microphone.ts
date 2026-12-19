import { NoteDetector } from './noteDetector';

/** 8192 samples at 48 kHz: ~6 Hz per bin, enough to separate low notes. */
const FFT_SIZE = 8192;

/**
 * Listens to an acoustic piano through the microphone and reports which of the
 * expected notes were just played. See NoteDetector for how.
 */
export class MicrophoneInput {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private detector: NoteDetector | null = null;
  private db = new Float32Array(FFT_SIZE / 2);
  private magnitudes = new Float32Array(FFT_SIZE / 2);
  private wave = new Float32Array(FFT_SIZE);
  private _sensitivity = 0.5;

  get active(): boolean {
    return this.ctx !== null;
  }

  get sensitivity(): number {
    return this._sensitivity;
  }
  set sensitivity(value: number) {
    this._sensitivity = value;
    if (this.detector) this.detector.sensitivity = value;
  }

  /** Ask for the microphone and start listening. Call from a click (browsers require it). */
  async start(): Promise<void> {
    if (this.ctx) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        'The browser only allows the microphone on https pages or on localhost. Open the app at http://localhost:5173 on this computer.',
      );
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        // Raw sound: these filters are tuned for voices and would eat piano notes.
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (err) {
      const name = (err as DOMException).name;
      if (name === 'NotAllowedError') throw new Error('Microphone access was blocked. Allow it with the icon in the address bar, then try again.');
      if (name === 'NotFoundError') throw new Error('No microphone found.');
      throw err;
    }
    const ctx = new AudioContext();
    await ctx.resume();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0; // we need attacks, not a smooth display
    ctx.createMediaStreamSource(stream).connect(analyser);

    this.ctx = ctx;
    this.stream = stream;
    this.analyser = analyser;
    this.detector = new NoteDetector(ctx.sampleRate, FFT_SIZE);
    this.detector.sensitivity = this._sensitivity;
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close();
    this.ctx = null;
    this.stream = null;
    this.analyser = null;
    this.detector = null;
  }

  /**
   * Call every frame.
   * @param watched the notes the song is waiting for
   * @returns notes just played (among watched), and the input level 0..1
   */
  poll(watched: Iterable<number>): { notes: number[]; level: number } {
    const { ctx, analyser, detector } = this;
    if (!ctx || !analyser || !detector) return { notes: [], level: 0 };

    analyser.getFloatFrequencyData(this.db);
    for (let i = 0; i < this.db.length; i++) {
      const v = this.db[i];
      this.magnitudes[i] = Number.isFinite(v) ? 10 ** (v / 20) : 0;
    }
    const notes = detector.process(this.magnitudes, ctx.currentTime, watched);

    analyser.getFloatTimeDomainData(this.wave);
    let peak = 0;
    // The most recent ~50 ms is enough for a level meter.
    for (let i = this.wave.length - 2048; i < this.wave.length; i++) peak = Math.max(peak, Math.abs(this.wave[i]));
    return { notes, level: Math.min(1, peak) };
  }
}
