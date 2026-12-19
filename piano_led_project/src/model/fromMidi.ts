import { Midi } from '@tonejs/midi';
import { type Note, type Song, TempoMap, guessHand, sortNotes, songDuration } from './types';

export function parseMidi(data: ArrayBuffer, fallbackTitle = 'Untitled'): Song {
  const midi = new Midi(data);
  const ppq = midi.header.ppq;
  const tempoMap = new TempoMap(
    midi.header.tempos.map((t) => ({ quarter: t.ticks / ppq, bpm: t.bpm })),
  );

  const tracks = midi.tracks.filter((t) => t.notes.length > 0);
  // Common convention for piano MIDI: two tracks = right hand, left hand.
  // Otherwise guess from pitch.
  const twoHands = tracks.length === 2;

  const notes: Note[] = tracks.flatMap((track, ti) =>
    track.notes.map((n) => ({
      pitch: n.midi,
      start: n.time,
      duration: n.duration,
      velocity: n.velocity,
      track: ti,
      hand: twoHands ? (ti === 0 ? 'right' : 'left') : guessHand(n.midi),
      measure: Math.floor(midi.header.ticksToMeasures(n.ticks)),
    })),
  );

  sortNotes(notes);
  return {
    title: midi.name || fallbackTitle,
    source: 'midi',
    notes,
    duration: songDuration(notes),
    tempoMap,
  };
}
