/**
 * Play notes with the computer keyboard, laid out like a piano:
 *
 *   upper row   2 3   5 6 7   9 0   =        black keys
 *              Q W E R T Y U I O P [ ]       white keys, from C4
 *   lower row   S D   G H J   L ;            black keys
 *              Z X C V B N M , . /           white keys, from C3
 *
 * ← / → shift both rows down / up an octave.
 * Uses physical key positions (event.code), so it works on any layout.
 */

const LOWER: Record<string, number> = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8,
  KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12, KeyL: 13, Period: 14, Semicolon: 15, Slash: 16,
};
const UPPER: Record<string, number> = {
  KeyQ: 0, Digit2: 1, KeyW: 2, Digit3: 3, KeyE: 4, KeyR: 5, Digit5: 6, KeyT: 7, Digit6: 8,
  KeyY: 9, Digit7: 10, KeyU: 11, KeyI: 12, Digit9: 13, KeyO: 14, Digit0: 15, KeyP: 16,
  BracketLeft: 17, Equal: 18, BracketRight: 19,
};
const LOWER_BASE = 48; // C3
const UPPER_BASE = 60; // C4
const MIN_SHIFT = -2;
const MAX_SHIFT = 2;
const VELOCITY = 90;

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (pitch: number) => `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;

export type KeyboardNoteHandler = (on: boolean, pitch: number, velocity: number) => void;

export class ComputerKeyboard {
  enabled = true;
  octaveShift = 0;

  private held = new Map<string, number>(); // event.code -> pitch

  private onNote: KeyboardNoteHandler;
  private onOctaveChange?: () => void;

  constructor(target: Document, onNote: KeyboardNoteHandler, onOctaveChange?: () => void) {
    this.onNote = onNote;
    this.onOctaveChange = onOctaveChange;
    target.addEventListener('keydown', (e) => this.keydown(e));
    target.addEventListener('keyup', (e) => this.keyup(e));
    // Keys released while the window wasn't focused would otherwise stick.
    target.defaultView?.addEventListener('blur', () => this.releaseAll());
  }

  /** Lowest and highest note currently reachable, e.g. "C3–G5". */
  get rangeLabel(): string {
    const shift = this.octaveShift * 12;
    return `${noteName(LOWER_BASE + shift)}–${noteName(UPPER_BASE + 19 + shift)}`;
  }

  releaseAll(): void {
    for (const pitch of this.held.values()) this.onNote(false, pitch, 0);
    this.held.clear();
  }

  private keydown(e: KeyboardEvent): void {
    if (!this.enabled || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;

    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      e.preventDefault();
      const next = this.octaveShift + (e.code === 'ArrowRight' ? 1 : -1);
      if (next < MIN_SHIFT || next > MAX_SHIFT) return;
      this.releaseAll();
      this.octaveShift = next;
      this.onOctaveChange?.();
      return;
    }

    const pitch = this.pitchFor(e.code);
    if (pitch === undefined) return;
    e.preventDefault();
    if (e.repeat || this.held.has(e.code)) return;
    this.held.set(e.code, pitch);
    this.onNote(true, pitch, VELOCITY);
  }

  private keyup(e: KeyboardEvent): void {
    const pitch = this.held.get(e.code);
    if (pitch === undefined) return;
    this.held.delete(e.code);
    this.onNote(false, pitch, 0);
  }

  private pitchFor(code: string): number | undefined {
    const shift = this.octaveShift * 12;
    if (code in LOWER) return LOWER_BASE + LOWER[code] + shift;
    if (code in UPPER) return UPPER_BASE + UPPER[code] + shift;
    return undefined;
  }
}

/** Don't steal keys from text fields and dropdowns. */
function isTyping(target: EventTarget | null): boolean {
  if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button'].includes(target.type);
  return target instanceof HTMLElement && target.isContentEditable;
}
