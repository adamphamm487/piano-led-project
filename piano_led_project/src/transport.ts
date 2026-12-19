/**
 * The single clock. Owns current time, playback rate and loop points.
 * Every view reads `transport.time`; nothing keeps its own time.
 *
 * Optionally an audio recording is attached. While it plays, the recording
 * is the master clock: the transport follows it, so visuals stay locked to
 * what you hear even if the browser's audio drifts or stalls.
 */

/** A half-open time range [from, to) that was played during one tick. */
export type Segment = [from: number, to: number];

type Listener = () => void;

/** Drift (seconds) beyond which we jump to the recording instead of easing toward it. */
const HARD_SYNC_THRESHOLD = 0.3;
/** Fraction of the remaining drift corrected per frame. */
const SOFT_SYNC_RATE = 0.1;

export class Transport {
  time = 0;
  /** max(song length, recording length) in song time. */
  duration = 0;
  rate = 1;
  playing = false;
  loop: { start: number; end: number } | null = null;

  /**
   * Wait mode: don't play past this time until it's cleared (the player hasn't
   * played the notes there yet). The transport stays "playing" while it waits.
   */
  holdAt: number | null = null;

  /** Recording time (seconds) at song time 0. Positive: the recording starts before the notes. */
  mediaOffset = 0;

  private songDuration = 0;
  private media: HTMLMediaElement | null = null;
  private lastNow = 0;
  private listeners = new Set<Listener>();

  /** Called on play/pause/seek, so views can react (e.g. stop sounding notes). */
  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setSongDuration(seconds: number): void {
    this.songDuration = seconds;
    this.updateDuration();
  }

  /** Attach (or with null, detach) an audio recording that plays in sync. */
  attachMedia(media: HTMLMediaElement | null): void {
    if (this.media && this.media !== media) this.media.pause();
    this.media = media;
    if (media) {
      media.preservesPitch = true; // slow down without lowering the pitch
      media.playbackRate = this.rate;
    }
    this.updateDuration();
    this.syncMedia(true);
  }

  setMediaOffset(seconds: number): void {
    this.mediaOffset = seconds;
    this.updateDuration();
    this.syncMedia(true);
  }

  setRate(rate: number): void {
    this.rate = rate;
    if (this.media) this.media.playbackRate = rate;
  }

  play(): void {
    if (this.playing) return;
    if (this.time >= this.duration) this.time = this.loop?.start ?? 0;
    this.playing = true;
    this.lastNow = performance.now();
    this.syncMedia(true);
    this.emit();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.syncMedia(false);
    this.emit();
  }

  /** Playing, but held at `holdAt` waiting for the player. */
  get waiting(): boolean {
    return this.playing && this.holdAt !== null && this.time >= this.holdAt - 1e-9;
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(time: number): void {
    this.time = Math.min(Math.max(0, time), this.duration);
    this.syncMedia(true);
    this.emit();
  }

  setLoop(start: number, end: number): void {
    this.loop = end > start ? { start, end } : null;
  }

  /**
   * Advance the clock to `now` (ms, same base as performance.now / rAF).
   * Returns the time ranges that were played, so audio can trigger exactly
   * the notes inside them, including across a loop wrap.
   */
  tick(now: number): Segment[] {
    const dt = ((now - this.lastNow) / 1000) * this.rate;
    this.lastNow = now;
    if (!this.playing || dt <= 0) return [];

    const from = this.time;
    let to = from + Math.min(dt, 0.25); // cap big gaps (tab was hidden)

    // Follow the recording while it's actually playing.
    const m = this.media;
    if (m && !m.paused && !m.seeking && m.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
      const mediaTime = m.currentTime - this.mediaOffset;
      const drift = mediaTime - to;
      to = Math.abs(drift) > HARD_SYNC_THRESHOLD ? mediaTime : to + drift * SOFT_SYNC_RATE;
      to = Math.max(to, from); // if the recording lags, wait for it rather than run backwards
    }

    // Wait mode: stop at the hold point (unless the loop wraps before it).
    const hold = this.holdAt;
    if (hold !== null && from <= hold && to > hold && !(this.loop && hold >= this.loop.end)) {
      this.time = hold;
      if (m && !m.paused) m.pause(); // the recording waits too; it resumes from here
      return from < hold ? [[from, hold]] : [];
    }

    if (this.loop && from < this.loop.end && to >= this.loop.end) {
      const overflow = to - this.loop.end;
      this.time = this.loop.start + overflow;
      this.syncMedia(true);
      return [[from, this.loop.end], [this.loop.start, this.time]];
    }
    if (to >= this.duration) {
      this.time = this.duration;
      this.pause();
      return [[from, this.duration + 1e-6]];
    }
    this.time = to;
    // Starts the recording once we reach it (e.g. notes begin before the recording does).
    this.syncMedia(false);
    return [[from, to]];
  }

  private updateDuration(): void {
    const m = this.media;
    const mediaEnd = m && Number.isFinite(m.duration) ? m.duration - this.mediaOffset : 0;
    this.duration = Math.max(this.songDuration, mediaEnd);
    if (this.time > this.duration) this.time = this.duration;
  }

  /** Make the recording match the transport: play/pause it, and move it when `seek` is set. */
  private syncMedia(seek: boolean): void {
    const m = this.media;
    if (!m) return;
    const pos = this.time + this.mediaOffset;
    const inRange = pos >= 0 && pos < m.duration;

    if (!this.playing || !inRange) {
      if (!m.paused) m.pause();
      if (seek) m.currentTime = Math.min(Math.max(0, pos), m.duration || 0);
      return;
    }
    if (seek || m.paused) m.currentTime = pos;
    if (m.paused) m.play().catch((err) => console.warn('Recording could not start:', err));
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}
