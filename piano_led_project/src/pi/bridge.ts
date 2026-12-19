import { type PiNoteEvent, formatPiMessage, parsePiMessage } from './protocol';

/**
 * Connection to Piano LED Visualizer on a Raspberry Pi.
 *
 * The app runs inside the Pi's Practice page (set "Practice tool URL" in the
 * Pi's settings to this app's address). That page relays messages between us
 * and the Pi over its websocket:
 *   piano keys  -> Pi -> practice page -> postMessage -> this app
 *   this app    -> postMessage -> practice page -> Pi -> LEDs
 */
export class PiBridge {
  /** True when running inside another page (presumably the Pi's Practice page). */
  readonly embedded = window.parent !== window;
  /** Origin of the Pi's web interface, e.g. http://192.168.1.50 */
  readonly piOrigin: string | null = this.embedded ? parentOrigin() : null;
  /**
   * Whether we can call the Pi's HTTP settings API. Browsers block plain-http
   * requests from an https page, so this needs the app served over http.
   */
  readonly canUseApi =
    this.piOrigin !== null && !(location.protocol === 'https:' && this.piOrigin.startsWith('http:'));

  private listeners = new Set<(e: PiNoteEvent) => void>();

  constructor() {
    if (this.connected) window.addEventListener('message', this.onMessage);
  }

  get connected(): boolean {
    return this.piOrigin !== null;
  }

  /** Piano key presses and releases. */
  onNote(fn: (e: PiNoteEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  sendNote(on: boolean, pitch: number, velocity: number, channel: number): void {
    if (!this.piOrigin) return;
    window.parent.postMessage(
      { type: 'midi_message', data: formatPiMessage(on, pitch, velocity, channel) },
      this.piOrigin,
    );
  }

  /**
   * Call the Pi's /api/change_setting. Cross-origin, so the response can't be
   * read; the request still reaches the Pi. Resolves once it has completed.
   */
  async changeSetting(name: string, value: string): Promise<void> {
    if (!this.canUseApi) return;
    const url = `${this.piOrigin}/api/change_setting?setting_name=${encodeURIComponent(name)}&value=${encodeURIComponent(value)}`;
    await fetch(url, { mode: 'no-cors' });
  }

  private onMessage = (event: MessageEvent): void => {
    if (event.source !== window.parent || event.origin !== this.piOrigin) return;
    const data = event.data as { type?: unknown; data?: unknown } | null;
    if (data?.type !== 'midi_message' || typeof data.data !== 'string') return;
    const note = parsePiMessage(data.data);
    if (note) for (const fn of this.listeners) fn(note);
  };
}

function parentOrigin(): string | null {
  // Chrome/Safari know the embedding page's origin; Firefox falls back to the referrer.
  const ancestor = location.ancestorOrigins?.[0];
  if (ancestor && ancestor !== 'null') return ancestor;
  try {
    return document.referrer ? new URL(document.referrer).origin : null;
  } catch {
    return null;
  }
}
