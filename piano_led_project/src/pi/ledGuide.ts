import { type Note, type Song, lowerBound } from '../model/types';
import { HAND_CHANNEL } from './protocol';

export type SendNote = (on: boolean, pitch: number, velocity: number, channel: number) => void;

/**
 * Lights the Pi's LEDs for the song's notes at the current time.
 * Every frame it works out which keys should be lit and sends only the
 * changes, so it follows play, pause, seek, loops and recordings alike.
 */
export class LedGuide {
  enabled = true;
  /** Light keys this many seconds before the note (0 = exactly on time). */
  leadTime = 0;

  /** pitch -> the note currently lit on it */
  private lit = new Map<number, { index: number; channel: number }>();
  private notes: Note[] = [];
  private maxDuration = 0;

  private send: SendNote;

  constructor(send: SendNote) {
    this.send = send;
  }

  setSong(song: Song | null): void {
    this.clear();
    this.notes = song?.notes ?? [];
    this.maxDuration = this.notes.reduce((m, n) => Math.max(m, n.duration), 0);
  }

  update(time: number): void {
    const want = new Map<number, number>(); // pitch -> note index
    if (this.enabled) {
      const t = time + this.leadTime;
      const notes = this.notes;
      for (let i = lowerBound(notes, t - this.maxDuration); i < notes.length && notes[i].start <= t; i++) {
        const n = notes[i];
        // End each light a little early so a repeated note visibly re-lights.
        const gap = Math.min(0.06, n.duration * 0.25);
        if (n.start + n.duration - gap > t) want.set(n.pitch, i);
      }
    }

    for (const [pitch, lit] of this.lit) {
      if (want.get(pitch) !== lit.index) {
        this.send(false, pitch, 0, lit.channel);
        this.lit.delete(pitch);
      }
    }
    for (const [pitch, index] of want) {
      if (this.lit.has(pitch)) continue;
      const n = this.notes[index];
      const channel = HAND_CHANNEL[n.hand];
      this.send(true, pitch, n.velocity * 127, channel);
      this.lit.set(pitch, { index, channel });
    }
  }

  /** Turn every LED this guide lit off. */
  clear(): void {
    for (const [pitch, lit] of this.lit) this.send(false, pitch, 0, lit.channel);
    this.lit.clear();
  }
}
