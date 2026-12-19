/**
 * Dev-only stand-in for Piano LED Visualizer's Practice page (pi-simulator.html).
 *
 * Like the real page it shows the app in an iframe and relays notes:
 *   app -> LEDs:  { type: 'midi_message', data: 'midi_eventnote_on ...' } from the iframe
 *   piano -> app: the same message format, posted into the iframe
 * The LED colours follow the Pi's rules (lib/learning_router.py,
 * lib/midi_event_processor.py, config/default_settings.xml).
 * Hand colours come from the dev server's fake settings API (vite.config.ts).
 */
import { ComputerKeyboard, noteName } from '../input/computerKeyboard';
import { parsePiMessage } from '../pi/protocol';

// --- The Pi's rules ------------------------------------------------------------
const GUIDE_CHANNELS = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
const RIGHT_HAND_CHANNELS = new Set([6, 7, 8, 9, 10, 12]);
const HAND_COLOR_LIST = [
  [0, 255, 0], [0, 0, 255], [255, 128, 0], [255, 255, 0], [0, 255, 255],
  [255, 0, 255], [255, 0, 0], [255, 255, 255], [0, 0, 0],
];
const HAND_COLOR_NAMES = ['Green', 'Blue', 'Orange', 'Yellow', 'Cyan', 'Magenta', 'Red', 'White', 'Off'];
const SINGLE_COLOR = [255, 255, 255]; // default "Single" colour mode

// --- Elements -------------------------------------------------------------------
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const iframe = $<HTMLIFrameElement>('app');
const ledCanvas = $<HTMLCanvasElement>('leds');
const pianoCanvas = $<HTMLCanvasElement>('piano');
const velocityMode = $<HTMLInputElement>('velocity');
const handsLabel = $<HTMLSpanElement>('hands');
const focusLabel = $<HTMLSpanElement>('focus');
const log = $<HTMLPreElement>('log');
$('toggle-log').addEventListener('click', () => log.classList.toggle('open'));

const appOrigin = location.origin;
let hands = { hand_colorR: 0, hand_colorL: 1 };
const leds = new Map<number, { channel: number; velocity: number }>();
const pianoHeld = new Set<number>();

function logLine(text: string): void {
  log.textContent = `${new Date().toLocaleTimeString()}  ${text}\n${log.textContent ?? ''}`.slice(0, 6000);
}

// --- App -> LEDs ------------------------------------------------------------------
window.addEventListener('message', (e) => {
  if (e.source !== iframe.contentWindow || e.origin !== appOrigin) return;
  const data = e.data as { type?: unknown; data?: unknown } | null;
  if (data?.type !== 'midi_message' || typeof data.data !== 'string') return;
  logLine(`app → LEDs   ${data.data}`);
  const note = parsePiMessage(data.data);
  if (!note) return;
  if (note.type === 'on') leds.set(note.pitch, { channel: note.channel, velocity: note.velocity });
  else leds.delete(note.pitch);
});

function ledColor(channel: number): number[] {
  if (!GUIDE_CHANNELS.has(channel)) return SINGLE_COLOR;
  const index = RIGHT_HAND_CHANNELS.has(channel) ? hands.hand_colorR : hands.hand_colorL;
  return HAND_COLOR_LIST[index] ?? SINGLE_COLOR;
}

// --- Piano -> app -----------------------------------------------------------------
function pianoNote(on: boolean, pitch: number, velocity: number): void {
  if (pitch < 21 || pitch > 108) return;
  if (on) pianoHeld.add(pitch);
  else pianoHeld.delete(pitch);
  // Exactly what the Pi sends (lib/midiports.py, _maybe_forward_to_websocket).
  const msg = `midi_event${on ? 'note_on' : 'note_off'} channel=0 note=${pitch} velocity=${on ? velocity : 0} time=0`;
  logLine(`piano → app  ${msg}`);
  iframe.contentWindow?.postMessage({ type: 'midi_message', data: msg }, appOrigin);
}

const keyboard = new ComputerKeyboard(document, pianoNote, updateFocusLabel);

// Click / touch the piano strip.
let pointerPitch: number | null = null;
pianoCanvas.addEventListener('pointerdown', (e) => {
  pianoCanvas.setPointerCapture(e.pointerId);
  pointerPitch = keyAt(e.offsetX, e.offsetY);
  if (pointerPitch !== null) pianoNote(true, pointerPitch, 100);
});
const releasePointer = () => {
  if (pointerPitch !== null) pianoNote(false, pointerPitch, 0);
  pointerPitch = null;
};
pianoCanvas.addEventListener('pointerup', releasePointer);
pianoCanvas.addEventListener('pointercancel', releasePointer);

// Typing goes wherever focus is: here (through the simulated Pi) or the app (its own keyboard input).
function updateFocusLabel(): void {
  focusLabel.textContent =
    document.activeElement === iframe
      ? 'Typing goes to the app directly. Click the piano strip to type through the simulated Pi.'
      : `Typing plays the simulated piano (${keyboard.rangeLabel}, ← → octave).`;
}
setInterval(updateFocusLabel, 300);
updateFocusLabel();

// --- Hand colours from the fake settings API ----------------------------------------
async function pollHands(): Promise<void> {
  try {
    const res = await fetch('/__pi-sim/state');
    if (res.ok) hands = await res.json();
  } catch {
    // dev server restarting
  }
  handsLabel.textContent = `Pi hand colours: right ${HAND_COLOR_NAMES[hands.hand_colorR]}, left ${HAND_COLOR_NAMES[hands.hand_colorL]}`;
}
setInterval(pollHands, 500);
pollHands();

// --- Drawing --------------------------------------------------------------------------
// Same 88-key layout as the app's keyboard, so the LEDs line up with it.
const FIRST = 21;
const LAST = 108;
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);
let keys: { x: number; w: number; black: boolean }[] = [];

function layout(width: number): void {
  const ww = width / 52;
  const bw = ww * 0.6;
  keys = [];
  let white = 0;
  for (let p = FIRST; p <= LAST; p++) {
    if (isBlack(p)) keys[p] = { x: white * ww - bw / 2, w: bw, black: true };
    else keys[p] = { x: white++ * ww, w: ww, black: false };
  }
}

function keyAt(x: number, y: number): number | null {
  const blackHeight = pianoCanvas.clientHeight * 0.6;
  for (let p = FIRST; p <= LAST; p++) {
    const k = keys[p];
    if (k.black && y < blackHeight && x >= k.x && x < k.x + k.w) return p;
  }
  for (let p = FIRST; p <= LAST; p++) {
    const k = keys[p];
    if (!k.black && x >= k.x && x < k.x + k.w) return p;
  }
  return null;
}

function fit(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function draw(): void {
  layout(ledCanvas.clientWidth);

  const lc = fit(ledCanvas);
  const lh = ledCanvas.clientHeight;
  lc.fillStyle = '#101012';
  lc.fillRect(0, 0, ledCanvas.clientWidth, lh);
  for (let p = FIRST; p <= LAST; p++) {
    const k = keys[p];
    const cx = k.x + k.w / 2;
    const led = leds.get(p);
    const r = 4;
    if (led) {
      const [red, green, blue] = ledColor(led.channel);
      const b = velocityMode.checked ? led.velocity / 127 : 1;
      const color = `rgb(${red * b}, ${green * b}, ${blue * b})`;
      lc.shadowColor = color;
      lc.shadowBlur = 10;
      lc.fillStyle = color;
    } else {
      lc.shadowBlur = 0;
      lc.fillStyle = '#26272b';
    }
    lc.beginPath();
    lc.arc(cx, lh / 2, r, 0, Math.PI * 2);
    lc.fill();
  }
  lc.shadowBlur = 0;

  const pc = fit(pianoCanvas);
  const ph = pianoCanvas.clientHeight;
  for (let p = FIRST; p <= LAST; p++) {
    const k = keys[p];
    if (k.black) continue;
    pc.fillStyle = pianoHeld.has(p) ? '#c792ff' : '#f4f4f4';
    pc.fillRect(k.x + 0.5, 0, k.w - 1, ph);
    if (p % 12 === 0) {
      pc.fillStyle = '#999';
      pc.font = '9px system-ui';
      pc.fillText(noteName(p), k.x + 2, ph - 4);
    }
  }
  for (let p = FIRST; p <= LAST; p++) {
    const k = keys[p];
    if (!k.black) continue;
    pc.fillStyle = pianoHeld.has(p) ? '#9b5de5' : '#1b1b1b';
    pc.fillRect(k.x, 0, k.w, ph * 0.6);
  }

  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
