/**
 * The shared timeline model. Every view (falling notes, sheet music, audio)
 * reads from a Song, never from MIDI or MusicXML directly.
 */

export type Hand = 'right' | 'left' | 'unknown';

export interface Note {
  /** MIDI pitch number (21 = A0, 60 = middle C, 108 = C8). */
  pitch: number;
  /** Start time in seconds (tempo map already applied). */
  start: number;
  /** Duration in seconds. */
  duration: number;
  /** 0..1 */
  velocity: number;
  /** Source track / part index. */
  track: number;
  hand: Hand;
  /** 0-based measure index, if known. */
  measure?: number;
}

export interface TempoEvent {
  /** Position in quarter notes from the start of the piece. */
  quarter: number;
  /** Quarter notes per minute. */
  bpm: number;
}

export interface Song {
  title: string;
  source: 'midi' | 'musicxml';
  /** Sorted by start time. */
  notes: Note[];
  /** Total length in seconds. */
  duration: number;
  tempoMap: TempoMap;
  /** Raw MusicXML text, when available: the sheet view renders it. */
  musicXml?: string;
}

interface TempoPoint {
  quarter: number;
  time: number;
  secondsPerQuarter: number;
}

/**
 * Converts between score position (quarter notes) and time (seconds),
 * respecting tempo changes. Don't assume a constant tempo anywhere else.
 */
export class TempoMap {
  private points: TempoPoint[] = [];

  constructor(events: TempoEvent[]) {
    const sorted = events
      .filter((e) => e.bpm > 0 && Number.isFinite(e.bpm))
      .sort((a, b) => a.quarter - b.quarter);
    if (sorted.length === 0 || sorted[0].quarter > 0) {
      sorted.unshift({ quarter: 0, bpm: sorted[0]?.bpm ?? 120 });
    }
    let time = 0;
    for (const e of sorted) {
      const prev = this.points[this.points.length - 1];
      if (prev) time = prev.time + (e.quarter - prev.quarter) * prev.secondsPerQuarter;
      const point = { quarter: e.quarter, time, secondsPerQuarter: 60 / e.bpm };
      if (prev && prev.quarter === e.quarter) this.points[this.points.length - 1] = point;
      else this.points.push(point);
    }
  }

  quarterToSeconds(quarter: number): number {
    const p = this.findPoint((pt) => pt.quarter <= quarter);
    return p.time + (quarter - p.quarter) * p.secondsPerQuarter;
  }

  secondsToQuarter(seconds: number): number {
    const p = this.findPoint((pt) => pt.time <= seconds);
    return p.quarter + (seconds - p.time) / p.secondsPerQuarter;
  }

  /** Last point satisfying the (monotonic) predicate, or the first point. */
  private findPoint(pred: (p: TempoPoint) => boolean): TempoPoint {
    let lo = 0;
    let hi = this.points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pred(this.points[mid])) lo = mid;
      else hi = mid - 1;
    }
    return this.points[lo];
  }
}

/** Notes below this pitch are guessed as left hand when the file doesn't say. */
export const HAND_SPLIT_PITCH = 60; // middle C

/** Best-effort hand guess for files with no hand information. */
export function guessHand(pitch: number): Hand {
  return pitch < HAND_SPLIT_PITCH ? 'left' : 'right';
}

export function sortNotes(notes: Note[]): Note[] {
  return notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

export function songDuration(notes: Note[]): number {
  return notes.reduce((max, n) => Math.max(max, n.start + n.duration), 0);
}

/** Index of the first note with start >= time (notes sorted by start). */
export function lowerBound(notes: Note[], time: number): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].start < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
