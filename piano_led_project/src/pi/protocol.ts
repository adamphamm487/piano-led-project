/**
 * Message format of Piano LED Visualizer's practice bridge
 * (webinterface/templates/practice.html and lib/midiports.py on the Pi):
 *
 *   "midi_eventnote_on channel=0 note=60 velocity=127 time=0"
 *   "midi_eventnote_off channel=0 note=60 velocity=0 time=0"
 *
 * wrapped as { type: 'midi_message', data: <string> } in postMessage.
 * Channels are 0-based (mido).
 */
import type { Hand } from '../model/types';

export interface PiNoteEvent {
  type: 'on' | 'off';
  pitch: number;
  velocity: number;
  channel: number;
}

const PREFIX = 'midi_event';

export function parsePiMessage(message: string): PiNoteEvent | null {
  if (!message.startsWith(PREFIX)) return null;
  const [kind, ...fields] = message.slice(PREFIX.length).trim().split(/\s+/);
  if (kind !== 'note_on' && kind !== 'note_off') return null;

  const values: Record<string, number> = {};
  for (const field of fields) {
    const [key, value] = field.split('=');
    if (key && value !== undefined) values[key] = Number(value);
  }
  const pitch = values.note;
  if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) return null;
  const velocity = Number.isFinite(values.velocity) ? values.velocity : 0;
  return {
    // note_on with velocity 0 is a note-off by MIDI convention
    type: kind === 'note_on' && velocity > 0 ? 'on' : 'off',
    pitch,
    velocity,
    channel: Number.isInteger(values.channel) ? values.channel : 0,
  };
}

export function formatPiMessage(on: boolean, pitch: number, velocity: number, channel: number): string {
  const v = on ? Math.min(127, Math.max(1, Math.round(velocity))) : 0;
  return `${PREFIX}${on ? 'note_on' : 'note_off'} channel=${channel} note=${pitch} velocity=${v} time=0`;
}

/**
 * The Pi treats notes from software (not the piano) on channels 1–12 as
 * Synthesia-style hand guides and lights them in its hand colours:
 * channels 6–10 and 12 are the right hand, the rest the left
 * (lib/learning_router.py). Channel 0 uses the Pi's normal LED colour mode.
 */
export const HAND_CHANNEL: Record<Hand, number> = { right: 6, left: 1, unknown: 0 };
