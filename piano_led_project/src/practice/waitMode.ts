import type { Song } from '../model/types';

/** Notes starting within this many seconds of each other form one chord. */
const CHORD_WINDOW = 0.03;
/** Pressing a note up to this many seconds before it's due counts. */
const EARLY_WINDOW = 0.3;

interface Step {
  time: number;
  pitches: Set<number>;
}

/**
 * Wait mode: playback stops at each note (or chord) until you've played it.
 *
 * The song is split into steps, one per chord. The transport holds at the
 * current step's time (see Transport.holdAt) until every note of the step has
 * been pressed, then moves on. Wrong notes are ignored. Keys already held
 * from the previous chord must be pressed again.
 */
export class WaitMode {
  enabled = true;

  private steps: Step[] = [];
  private index = 0;
  private hits = new Set<number>();
  private lastTime = 0;

  setSong(song: Song | null): void {
    this.steps = [];
    for (const n of song?.notes ?? []) {
      if (n.pitch < 21 || n.pitch > 108) continue;
      const last = this.steps[this.steps.length - 1];
      if (last && n.start - last.time <= CHORD_WINDOW) last.pitches.add(n.pitch);
      else this.steps.push({ time: n.start, pitches: new Set([n.pitch]) });
    }
    this.index = 0;
    this.hits.clear();
    this.lastTime = 0;
  }

  /** Where the transport must stop and wait, or null. */
  get holdAt(): number | null {
    return this.enabled && this.index < this.steps.length ? this.steps[this.index].time : null;
  }

  /** Notes of the current step not played yet. */
  get remaining(): number[] {
    const step = this.steps[this.index];
    return step ? [...step.pitches].filter((p) => !this.hits.has(p)) : [];
  }

  /** Call every frame: follows seeks and loop wraps. */
  sync(time: number): void {
    const step = this.steps[this.index];
    const movedBack = time < this.lastTime - 1e-3;
    const skippedPast = step !== undefined && time > step.time + 1e-3;
    if (movedBack || skippedPast) this.resetTo(time);
    this.lastTime = time;
  }

  /**
   * A key was pressed. Returns the time of the step it completed, or null.
   * @param anyDistance count the press however far ahead the step is (used while paused)
   */
  press(pitch: number, time: number, anyDistance = false): number | null {
    if (!this.enabled) return null;
    const step = this.steps[this.index];
    if (!step || !step.pitches.has(pitch)) return null;
    if (!anyDistance && time < step.time - EARLY_WINDOW) return null;
    this.hits.add(pitch);
    if (this.hits.size < step.pitches.size) return null;
    this.index++;
    this.hits.clear();
    return step.time;
  }

  /** Make the first step at or after `time` current. */
  resetTo(time: number): void {
    let lo = 0;
    let hi = this.steps.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.steps[mid].time < time - 1e-3) lo = mid + 1;
      else hi = mid;
    }
    this.index = lo;
    this.hits.clear();
    this.lastTime = time;
  }
}
