import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import type { Song } from '../model/types';

interface CursorStep {
  /** Time in seconds on the song timeline. */
  time: number;
  /** How many cursor.next() calls from reset() reach this step. */
  step: number;
}

/**
 * Renders MusicXML once with OSMD and only moves the cursor afterwards.
 * Never re-render per frame.
 */
export class SheetMusicView {
  private osmd: OpenSheetMusicDisplay;
  private steps: CursorStep[] = [];
  private currentStep = 0;
  private currentIndex = -1;
  private ready = false;

  constructor(
    private scroller: HTMLElement,
    target: HTMLElement,
    private message: HTMLElement,
  ) {
    this.osmd = new OpenSheetMusicDisplay(target, {
      backend: 'svg',
      autoResize: true,
      drawTitle: true,
      followCursor: false,
    });
  }

  async load(song: Song): Promise<void> {
    this.ready = false;
    this.steps = [];
    this.osmd.clear();

    if (!song.musicXml) {
      this.showMessage('Sheet music needs a MusicXML file. MIDI files show falling notes only (for now).');
      return;
    }

    this.showMessage('Rendering sheet music…');
    await this.osmd.load(song.musicXml);
    this.osmd.render();
    this.showMessage('');

    const cursor = this.osmd.cursor;
    cursor.show();
    cursor.reset();

    // Walk the cursor once and record the time of each step. OSMD unrolls
    // repeats, but our timeline reads the score straight through, so we
    // use the source (on-page) timestamp and keep only forward-moving steps.
    let step = 0;
    let lastTime = -Infinity;
    while (!cursor.Iterator.EndReached) {
      const quarter = cursor.Iterator.CurrentSourceTimestamp.RealValue * 4;
      const time = song.tempoMap.quarterToSeconds(quarter);
      if (time > lastTime) {
        this.steps.push({ time, step });
        lastTime = time;
      }
      cursor.next();
      step++;
    }

    cursor.reset();
    this.currentStep = 0;
    this.currentIndex = -1;
    this.scroller.scrollTop = 0;
    this.ready = true;
    this.update(0);
  }

  /** Call every frame; only touches the DOM when the step changes. */
  update(time: number): void {
    if (!this.ready || this.steps.length === 0) return;
    const index = this.indexAt(time);
    if (index === this.currentIndex) return;
    this.currentIndex = index;
    this.moveCursorTo(this.steps[index].step);
    this.scrollToCursor();
  }

  private indexAt(time: number): number {
    let lo = 0;
    let hi = this.steps.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.steps[mid].time <= time + 1e-4) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  private moveCursorTo(step: number): void {
    const cursor = this.osmd.cursor;
    if (step < this.currentStep) {
      cursor.reset();
      this.currentStep = 0;
    }
    while (this.currentStep < step) {
      cursor.next();
      this.currentStep++;
    }
  }

  private scrollToCursor(): void {
    const el = this.osmd.cursor.cursorElement;
    if (!el) return;
    const box = this.scroller.getBoundingClientRect();
    const c = el.getBoundingClientRect();
    if (c.top < box.top || c.bottom > box.bottom) {
      this.scroller.scrollTo({ top: this.scroller.scrollTop + c.top - box.top - 24, behavior: 'smooth' });
    }
  }

  private showMessage(text: string): void {
    this.message.textContent = text;
    this.message.hidden = !text;
  }
}
