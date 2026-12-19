import { type Hand, type Note, type Song, type TempoEvent, TempoMap, guessHand, sortNotes, songDuration } from './types';

/**
 * Minimal MusicXML (score-partwise, uncompressed) to timeline parser.
 * Handles divisions, chords, backup/forward, ties, grace notes (skipped),
 * multiple staves (staff 1 = right hand, staff 2 = left hand; single-staff
 * parts guess the hand from pitch) and tempo
 * from <sound tempo> or <metronome>.
 *
 * Repeats are NOT unrolled: the score is played straight through, the same
 * way it reads on the page. The sheet view uses the same convention.
 */

interface RawNote {
  pitch: number;
  startQ: number;
  durQ: number;
  velocity: number;
  track: number;
  hand: Hand;
  measure: number;
}

const STEP_SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const BEAT_UNIT_QUARTERS: Record<string, number> = {
  whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25, '32nd': 0.125,
};

const child = (el: Element, tag: string) => Array.from(el.children).find((c) => c.tagName === tag);
const children = (el: Element, tag: string) => Array.from(el.children).filter((c) => c.tagName === tag);
const num = (el: Element | undefined | null, fallback = 0) => {
  const v = el ? parseFloat(el.textContent ?? '') : NaN;
  return Number.isFinite(v) ? v : fallback;
};

export function parseMusicXml(xml: string, fallbackTitle = 'Untitled'): Song {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Could not parse MusicXML file.');
  const root = doc.documentElement;
  if (root.tagName !== 'score-partwise') {
    throw new Error(`Only score-partwise MusicXML is supported (got <${root.tagName}>).`);
  }

  const title =
    doc.querySelector('work > work-title')?.textContent?.trim() ||
    doc.querySelector('movement-title')?.textContent?.trim() ||
    fallbackTitle;

  const tempoEvents: TempoEvent[] = [];
  const raw: RawNote[] = [];

  children(root, 'part').forEach((part, partIndex) => {
    let divisions = 1;
    let staves = 1;
    let measureStartQ = 0;
    const openTies = new Map<string, RawNote>();

    children(part, 'measure').forEach((measure, measureIndex) => {
      let pos = 0; // in divisions, relative to measure start
      let maxPos = 0;
      let lastNoteStart = 0;
      const atQ = () => measureStartQ + pos / divisions;
      const addTempo = (bpm: number) => {
        // Tempo is global; take it from the first part only.
        if (partIndex === 0 && bpm > 0) tempoEvents.push({ quarter: atQ(), bpm });
      };

      for (const el of Array.from(measure.children)) {
        switch (el.tagName) {
          case 'attributes': {
            const d = num(child(el, 'divisions'));
            if (d > 0) divisions = d;
            const s = num(child(el, 'staves'));
            if (s > 0) staves = s;
            break;
          }
          case 'backup':
            pos -= num(child(el, 'duration'));
            break;
          case 'forward':
            pos += num(child(el, 'duration'));
            maxPos = Math.max(maxPos, pos);
            break;
          case 'sound':
            addTempo(parseFloat(el.getAttribute('tempo') ?? ''));
            break;
          case 'direction': {
            const sound = child(el, 'sound');
            const soundTempo = parseFloat(sound?.getAttribute('tempo') ?? '');
            if (Number.isFinite(soundTempo)) {
              addTempo(soundTempo);
            } else {
              const metronome = el.querySelector('metronome');
              const unit = metronome?.querySelector('beat-unit')?.textContent?.trim();
              const perMinute = num(metronome?.querySelector('per-minute'));
              if (unit && perMinute > 0) {
                const dotted = metronome?.querySelector('beat-unit-dot') ? 1.5 : 1;
                addTempo(perMinute * (BEAT_UNIT_QUARTERS[unit] ?? 1) * dotted);
              }
            }
            break;
          }
          case 'note': {
            if (child(el, 'grace')) break; // grace notes take no time
            const isChord = !!child(el, 'chord');
            const dur = num(child(el, 'duration'));
            const start = isChord ? lastNoteStart : pos;
            if (!isChord) {
              lastNoteStart = pos;
              pos += dur;
              maxPos = Math.max(maxPos, pos);
            }

            const pitchEl = child(el, 'pitch');
            if (!pitchEl || child(el, 'rest')) break;
            const step = child(pitchEl, 'step')?.textContent?.trim() ?? 'C';
            const pitch =
              (num(child(pitchEl, 'octave'), 4) + 1) * 12 +
              (STEP_SEMITONES[step] ?? 0) +
              num(child(pitchEl, 'alter'));

            const staff = num(child(el, 'staff'), 1);
            const voice = child(el, 'voice')?.textContent?.trim() ?? '1';
            const hand: Hand = staves >= 2 ? (staff === 1 ? 'right' : 'left') : guessHand(pitch);
            const startQ = measureStartQ + start / divisions;
            const durQ = dur / divisions;

            const tieTypes = children(el, 'tie').map((t) => t.getAttribute('type'));
            const tieKey = `${pitch}:${voice}`;
            const tiedFrom = tieTypes.includes('stop') ? openTies.get(tieKey) : undefined;
            if (tiedFrom) {
              // Continuation of a tied note: extend it instead of re-striking.
              tiedFrom.durQ = startQ + durQ - tiedFrom.startQ;
              if (!tieTypes.includes('start')) openTies.delete(tieKey);
              break;
            }

            const note: RawNote = {
              pitch, startQ, durQ, velocity: 0.7, track: partIndex, hand, measure: measureIndex,
            };
            raw.push(note);
            if (tieTypes.includes('start')) openTies.set(tieKey, note);
            break;
          }
        }
      }
      measureStartQ += maxPos / divisions;
    });
  });

  const tempoMap = new TempoMap(tempoEvents);
  const notes: Note[] = raw.map((n) => {
    const start = tempoMap.quarterToSeconds(n.startQ);
    return {
      pitch: n.pitch,
      start,
      duration: tempoMap.quarterToSeconds(n.startQ + n.durQ) - start,
      velocity: n.velocity,
      track: n.track,
      hand: n.hand,
      measure: n.measure,
    };
  });

  sortNotes(notes);
  return { title, source: 'musicxml', notes, duration: songDuration(notes), tempoMap, musicXml: xml };
}
