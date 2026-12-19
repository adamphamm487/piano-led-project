import { type Hand, type Note, type Song, lowerBound } from '../model/types';

const FIRST_KEY = 21; // A0
const LAST_KEY = 108; // C8
const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (pitch: number) => BLACK.has(pitch % 12);

/** Default colour per hand; change at runtime with setHandColor(). Black-key shades are derived. */
const HAND_COLORS: Record<Hand, string> = {
  right: '#5b9cff', // blue
  left: '#ffab70', // orange
  unknown: '#b39ddb', // purple (only if a parser can't tell)
};

/** Colours for keys you press on the piano. */
const PRESSED_COLORS = {
  correct: '#43d17a', // a song note is sounding (or about to) on this key
  wrong: '#ff5a5a',
  neutral: '#c792ff', // not playing along (paused)
};
/** A press this early before a note still counts as correct. */
const EARLY_TOLERANCE = 0.15;
/** How much darker black-key notes are than white-key notes (0..1). */
const BLACK_KEY_DARKEN = 0.4;

/** Darken a #rrggbb colour by mixing it toward black. */
function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) * (1 - amount));
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

const shadesOf = (base: string) => ({ white: base, black: darken(base, BLACK_KEY_DARKEN) });

interface KeyRect {
  x: number;
  w: number;
  black: boolean;
}

export class FallingNotesView {
  /** Seconds of music visible above the keyboard. */
  lookahead = 3;

  private ctx: CanvasRenderingContext2D;
  private keys: KeyRect[] = [];
  private width = 0;
  private height = 0;
  private keyboardHeight = 0;
  private song: Song | null = null;
  private maxDuration = 0;
  private palette = {
    right: shadesOf(HAND_COLORS.right),
    left: shadesOf(HAND_COLORS.left),
    unknown: shadesOf(HAND_COLORS.unknown),
  };
  /** Keys held down on the real piano: pitch -> velocity. */
  private pressed: ReadonlyMap<number, number> = new Map();

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  setSong(song: Song): void {
    this.song = song;
    this.maxDuration = song.notes.reduce((m, n) => Math.max(m, n.duration), 0);
  }

  setHandColor(hand: Hand, base: string): void {
    this.palette[hand] = shadesOf(base);
  }

  /** Show keys held on the real piano. The map is read live every frame. */
  setPressedKeys(pressed: ReadonlyMap<number, number>): void {
    this.pressed = pressed;
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.layoutKeys();
  }

  private layoutKeys(): void {
    let whiteCount = 0;
    for (let p = FIRST_KEY; p <= LAST_KEY; p++) if (!isBlack(p)) whiteCount++;
    const ww = this.width / whiteCount;
    const bw = ww * 0.6;
    this.keyboardHeight = Math.min(ww * 5.5, this.height * 0.3);
    this.keys = [];
    let whiteIndex = 0;
    for (let p = FIRST_KEY; p <= LAST_KEY; p++) {
      if (isBlack(p)) {
        this.keys[p] = { x: whiteIndex * ww - bw / 2, w: bw, black: true };
      } else {
        this.keys[p] = { x: whiteIndex * ww, w: ww, black: false };
        whiteIndex++;
      }
    }
  }

  private colorFor(note: Note): string {
    const shades = this.palette[note.hand];
    return isBlack(note.pitch) ? shades.black : shades.white;
  }

  /** @param judging colour your key presses as right/wrong (while the song plays) */
  draw(time: number, judging = false): void {
    const { ctx, width, height } = this;
    const kbTop = height - this.keyboardHeight;
    const pps = kbTop / this.lookahead; // pixels per second

    ctx.fillStyle = '#16181d';
    ctx.fillRect(0, 0, width, height);

    // Guide lines at every C.
    ctx.fillStyle = '#23262e';
    for (let p = 24; p <= LAST_KEY; p += 12) ctx.fillRect(this.keys[p].x, 0, 1, kbTop);

    const active = new Map<number, Note>();
    const expected = new Set<number>(); // keys you should be holding now (or very soon)
    const notes = this.song?.notes ?? [];
    const end = time + this.lookahead;

    // Notes sorted by start; anything that started before (time - maxDuration) has ended.
    for (let i = lowerBound(notes, time - this.maxDuration); i < notes.length; i++) {
      const n = notes[i];
      if (n.start > end) break;
      if (n.start + n.duration < time) continue;
      const key = this.keys[n.pitch];
      if (!key) continue;
      if (n.start <= time) active.set(n.pitch, n);
      if (n.start <= time + EARLY_TOLERANCE) expected.add(n.pitch);

      const yBottom = kbTop - (n.start - time) * pps;
      const h = Math.max(4, n.duration * pps);
      const yTop = Math.max(0, yBottom - h);
      const visibleBottom = Math.min(yBottom, kbTop);
      if (visibleBottom <= yTop) continue;

      ctx.fillStyle = this.colorFor(n);
      ctx.beginPath();
      ctx.roundRect(key.x + 1, yTop, key.w - 2, visibleBottom - yTop, 3);
      ctx.fill();
    }

    this.drawKeyboard(kbTop, active);
    this.drawPressed(kbTop, expected, judging);
  }

  /** A marker on each key held on the real piano. */
  private drawPressed(top: number, expected: Set<number>, judging: boolean): void {
    if (this.pressed.size === 0) return;
    const { ctx } = this;
    for (const pitch of this.pressed.keys()) {
      const k = this.keys[pitch];
      if (!k) continue;
      ctx.fillStyle = !judging
        ? PRESSED_COLORS.neutral
        : expected.has(pitch)
          ? PRESSED_COLORS.correct
          : PRESSED_COLORS.wrong;
      const keyHeight = k.black ? this.keyboardHeight * 0.62 : this.keyboardHeight;
      const size = Math.min(k.w * 0.7, 14);
      ctx.beginPath();
      ctx.roundRect(k.x + (k.w - size) / 2, top + keyHeight - size - 6, size, size, size / 2);
      ctx.fill();
      // A glow line above the keyboard so presses are visible from a distance.
      ctx.fillRect(k.x + 1, top - 5, k.w - 2, 3);
    }
  }

  private drawKeyboard(top: number, active: Map<number, Note>): void {
    const { ctx } = this;
    const h = this.keyboardHeight;

    ctx.fillStyle = '#c2185b';
    ctx.fillRect(0, top - 2, this.width, 2);

    for (let p = FIRST_KEY; p <= LAST_KEY; p++) {
      const k = this.keys[p];
      if (k.black) continue;
      const note = active.get(p);
      ctx.fillStyle = note ? this.colorFor(note) : '#f4f4f4';
      ctx.fillRect(k.x + 0.5, top, k.w - 1, h);
    }
    for (let p = FIRST_KEY; p <= LAST_KEY; p++) {
      const k = this.keys[p];
      if (!k.black) continue;
      const note = active.get(p);
      ctx.fillStyle = note ? this.colorFor(note) : '#1b1b1b';
      ctx.fillRect(k.x, top, k.w, h * 0.62);
    }
  }
}
