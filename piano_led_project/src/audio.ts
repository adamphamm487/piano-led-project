import * as Tone from 'tone';
import type { Segment } from './transport';
import { type Note, lowerBound } from './model/types';

/**
 * Simple synth playback driven by the transport's played segments.
 * Swap the PolySynth for a Tone.Sampler with piano samples later.
 */
export class AudioEngine {
  enabled = true;
  private synth: Tone.PolySynth | null = null;

  /** Must be called from a user gesture (browser autoplay rules). */
  async init(): Promise<void> {
    await Tone.start();
    if (this.synth) return;
    this.synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.005, decay: 0.4, sustain: 0.25, release: 0.8 },
    }).toDestination();
    this.synth.maxPolyphony = 64;
    this.synth.volume.value = -10;
  }

  play(notes: Note[], segments: Segment[], rate: number): void {
    if (!this.enabled || !this.synth) return;
    const now = Tone.now();
    for (const [from, to] of segments) {
      for (let i = lowerBound(notes, from); i < notes.length && notes[i].start < to; i++) {
        const n = notes[i];
        this.synth.triggerAttackRelease(
          Tone.Frequency(n.pitch, 'midi').toFrequency(),
          Math.max(0.05, n.duration / rate),
          now,
          n.velocity,
        );
      }
    }
  }

  /** Start a note you're playing live (computer keyboard). Not affected by `enabled`. */
  noteOn(pitch: number, velocity: number): void {
    this.synth?.triggerAttack(Tone.Frequency(pitch, 'midi').toFrequency(), Tone.now(), velocity);
  }

  noteOff(pitch: number): void {
    this.synth?.triggerRelease(Tone.Frequency(pitch, 'midi').toFrequency(), Tone.now());
  }

  stopAll(): void {
    this.synth?.releaseAll();
  }
}
