import './style.css';
import { AudioEngine } from './audio';
import { ComputerKeyboard, noteName } from './input/computerKeyboard';
import { MicrophoneInput } from './input/microphone';
import { fileKind, loadSongFile, loadSongUrl } from './model/load';
import type { Song } from './model/types';
import { PiBridge } from './pi/bridge';
import { HAND_PALETTE, type HandColorChoice, loadHandColors, saveHandColors, syncHandColorsToPi } from './pi/handColors';
import { LedGuide } from './pi/ledGuide';
import { WaitMode } from './practice/waitMode';
import { Transport } from './transport';
import { FallingNotesView } from './views/fallingNotes';
import { SheetMusicView } from './views/sheetMusic';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const ui = {
  file: $<HTMLInputElement>('file'),
  play: $<HTMLButtonElement>('play'),
  time: $<HTMLSpanElement>('time'),
  seek: $<HTMLInputElement>('seek'),
  speed: $<HTMLSelectElement>('speed'),
  loopA: $<HTMLButtonElement>('loop-a'),
  loopB: $<HTMLButtonElement>('loop-b'),
  loopClear: $<HTMLButtonElement>('loop-clear'),
  loopLabel: $<HTMLSpanElement>('loop-label'),
  synth: $<HTMLInputElement>('synth'),
  recordingGroup: $<HTMLSpanElement>('recording-group'),
  recordingOn: $<HTMLInputElement>('recording-on'),
  recordingName: $<HTMLSpanElement>('recording-name'),
  recordingOffset: $<HTMLInputElement>('recording-offset'),
  recordingRemove: $<HTMLButtonElement>('recording-remove'),
  title: $<HTMLSpanElement>('title'),
  colorRight: $<HTMLSelectElement>('color-right'),
  colorLeft: $<HTMLSelectElement>('color-left'),
  piGroup: $<HTMLSpanElement>('pi-group'),
  leds: $<HTMLInputElement>('leds'),
  keys: $<HTMLInputElement>('keys'),
  keysRange: $<HTMLSpanElement>('keys-range'),
  wait: $<HTMLInputElement>('wait'),
  mic: $<HTMLInputElement>('mic'),
  micLevel: $<HTMLSpanElement>('mic-level'),
  micSensitivity: $<HTMLInputElement>('mic-sensitivity'),
  micHeard: $<HTMLSpanElement>('mic-heard'),
};

const transport = new Transport();
const wait = new WaitMode();
wait.enabled = localStorage.getItem('waitMode') !== 'off';
const audio = new AudioEngine();
const falling = new FallingNotesView($<HTMLCanvasElement>('falling'));
const sheet = new SheetMusicView($('sheet'), $('osmd'), $('sheet-message'));
const pi = new PiBridge();
const leds = new LedGuide((on, pitch, velocity, channel) => pi.sendNote(on, pitch, velocity, channel));
/** Keys held on the real piano (via the Pi): pitch -> velocity. */
const pressedKeys = new Map<number, number>();
falling.setPressedKeys(pressedKeys);

let song: Song | null = null;
let seeking = false;
let loopStart: number | null = null;
/** An audio recording playing in sync with the song (e.g. the performance a MIDI was transcribed from). */
let recording: { el: HTMLAudioElement; url: string } | null = null;

async function setSong(next: Song): Promise<void> {
  transport.pause();
  removeRecording(); // a new song needs its own recording
  song = next;
  transport.setSongDuration(next.duration);
  transport.loop = null;
  loopStart = null;
  transport.seek(0);
  ui.title.textContent = next.title;
  updateLoopLabel();
  falling.setSong(next);
  leds.setSong(next);
  wait.setSong(next);
  try {
    await sheet.load(next);
  } catch (err) {
    console.error(err);
  }
}

async function attachRecording(file: File): Promise<void> {
  const url = URL.createObjectURL(file);
  const el = new Audio();
  el.preload = 'auto';
  try {
    await new Promise<void>((resolve, reject) => {
      el.addEventListener('loadedmetadata', () => resolve(), { once: true });
      el.addEventListener('error', () => reject(new Error(`Can't play ${file.name}: this browser may not support the format. Try MP3 or WAV.`)), { once: true });
      el.src = url;
    });
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }

  transport.pause();
  removeRecording();
  recording = { el, url };
  el.muted = !ui.recordingOn.checked;
  transport.attachMedia(el);
  transport.setMediaOffset(Number(ui.recordingOffset.value) / 1000 || 0);
  transport.seek(0);

  // You want to hear the recording, not the synth on top of it.
  setSynth(false);
  ui.recordingName.textContent = file.name;
  ui.recordingName.title = file.name;
  ui.recordingGroup.hidden = false;
}

function removeRecording(): void {
  if (!recording) return;
  transport.attachMedia(null);
  recording.el.removeAttribute('src');
  recording.el.load(); // releases the decoder
  URL.revokeObjectURL(recording.url);
  recording = null;
  ui.recordingGroup.hidden = true;
  ui.recordingOffset.value = '0';
  transport.setMediaOffset(0);
  setSynth(true);
}

function setSynth(on: boolean): void {
  ui.synth.checked = on;
  audio.enabled = on;
  if (!on) audio.stopAll();
}

function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function updateLoopLabel(): void {
  const l = transport.loop;
  if (l) ui.loopLabel.textContent = `${formatTime(l.start)}–${formatTime(l.end)}`;
  else if (loopStart !== null) ui.loopLabel.textContent = `${formatTime(loopStart)}–?`;
  else ui.loopLabel.textContent = '';
}

// --- Controls ---------------------------------------------------------------

async function togglePlay(): Promise<void> {
  if (!song) return;
  await audio.init(); // needs a user gesture the first time
  transport.toggle();
}

ui.play.addEventListener('click', togglePlay);
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) {
    e.preventDefault();
    togglePlay();
  }
});

// Pick a song, a recording, or both at once. A recording on its own is added to the current song.
ui.file.addEventListener('change', async () => {
  const files = Array.from(ui.file.files ?? []);
  ui.file.value = '';
  const songFile = files.find((f) => fileKind(f.name) === 'song');
  const audioFile = files.find((f) => fileKind(f.name) === 'audio');
  const unknown = files.filter((f) => fileKind(f.name) === 'unknown');
  try {
    if (unknown.length) throw new Error(`Unsupported file: ${unknown.map((f) => f.name).join(', ')}`);
    if (songFile) await setSong(await loadSongFile(songFile));
    if (audioFile) await attachRecording(audioFile);
  } catch (err) {
    alert((err as Error).message);
  }
});

ui.recordingOn.addEventListener('change', () => {
  if (recording) recording.el.muted = !ui.recordingOn.checked;
});
ui.recordingOffset.addEventListener('input', () => {
  transport.setMediaOffset(Number(ui.recordingOffset.value) / 1000 || 0);
});
ui.recordingRemove.addEventListener('click', removeRecording);

ui.seek.addEventListener('input', () => {
  seeking = true;
  transport.seek((Number(ui.seek.value) / 1000) * transport.duration);
});
ui.seek.addEventListener('change', () => (seeking = false));

ui.speed.addEventListener('change', () => transport.setRate(Number(ui.speed.value)));
ui.synth.addEventListener('change', () => setSynth(ui.synth.checked));

ui.loopA.addEventListener('click', () => {
  loopStart = transport.time;
  transport.loop = null;
  updateLoopLabel();
});
ui.loopB.addEventListener('click', () => {
  if (loopStart !== null && transport.time > loopStart) transport.setLoop(loopStart, transport.time);
  updateLoopLabel();
});
ui.loopClear.addEventListener('click', () => {
  loopStart = null;
  transport.loop = null;
  updateLoopLabel();
});

transport.onChange(() => {
  ui.play.textContent = transport.playing ? 'Pause' : 'Play';
  audio.stopAll();
});

// --- Raspberry Pi (Piano LED Visualizer) -------------------------------------

if (pi.connected) {
  ui.piGroup.hidden = false;
  ui.piGroup.title = `Connected through the Pi's Practice page (${pi.piOrigin})`;
  pi.onNote((e) => {
    if (e.type === 'on') {
      micShown.delete(e.pitch);
      pressedKeys.set(e.pitch, e.velocity);
      onPlayerPress(e.pitch);
    } else pressedKeys.delete(e.pitch);
  });
  ui.leds.addEventListener('change', () => (leds.enabled = ui.leds.checked));
  // Don't leave keys lit when the page closes or reloads.
  window.addEventListener('pagehide', () => leds.clear());
}

// --- Computer keyboard as a piano ---------------------------------------------

const keyboard = new ComputerKeyboard(
  document,
  (on, pitch, velocity) => {
    if (on) {
      micShown.delete(pitch); // now held by a key, not just heard
      pressedKeys.set(pitch, velocity);
      onPlayerPress(pitch);
      // The first key press also unlocks browser audio.
      audio.init().then(() => pressedKeys.has(pitch) && audio.noteOn(pitch, velocity / 127));
    } else {
      pressedKeys.delete(pitch);
      audio.noteOff(pitch);
    }
  },
  () => (ui.keysRange.textContent = keyboard.rangeLabel),
);
ui.keysRange.textContent = keyboard.rangeLabel;
ui.keys.addEventListener('change', () => {
  keyboard.enabled = ui.keys.checked;
  if (!keyboard.enabled) keyboard.releaseAll();
});

// --- Microphone (acoustic piano) ---------------------------------------------------

const mic = new MicrophoneInput();
mic.sensitivity = Number(localStorage.getItem('micSensitivity') ?? 0.5);
ui.micSensitivity.value = String(mic.sensitivity);
/** Notes the microphone heard, shown on the keyboard for a moment. */
const micShown = new Set<number>();
let micHeardUntil = 0;

ui.mic.addEventListener('change', async () => {
  if (!ui.mic.checked) {
    mic.stop();
    ui.micLevel.style.width = '0';
    ui.micHeard.textContent = '';
    return;
  }
  try {
    await mic.start();
    if (!wait.enabled) {
      ui.wait.checked = true;
      ui.wait.dispatchEvent(new Event('change')); // the mic listens for the notes the song waits for
    }
  } catch (err) {
    ui.mic.checked = false;
    alert((err as Error).message);
  }
});
ui.micSensitivity.addEventListener('input', () => {
  mic.sensitivity = Number(ui.micSensitivity.value);
  localStorage.setItem('micSensitivity', ui.micSensitivity.value);
});

function pollMicrophone(): void {
  if (!mic.active) return;
  const { notes, level } = mic.poll(song && wait.enabled ? wait.remaining : []);
  ui.micLevel.style.width = `${Math.round(Math.sqrt(level) * 100)}%`;
  for (const pitch of notes) {
    onPlayerPress(pitch);
    if (!pressedKeys.has(pitch)) {
      pressedKeys.set(pitch, 100);
      micShown.add(pitch);
      setTimeout(() => {
        if (micShown.delete(pitch)) pressedKeys.delete(pitch);
      }, 300);
    }
  }
  if (notes.length) {
    ui.micHeard.textContent = notes.map(noteName).join(' ');
    micHeardUntil = performance.now() + 1500;
  } else if (performance.now() > micHeardUntil) ui.micHeard.textContent = '';
}

// --- Wait mode --------------------------------------------------------------------

/** A key pressed on the piano or computer keyboard. */
function onPlayerPress(pitch: number): void {
  if (!song || !wait.enabled) return;
  if (transport.playing) {
    wait.press(pitch, transport.time);
    return;
  }
  // Paused: playing the next notes starts the song from there.
  const stepTime = wait.press(pitch, transport.time, true);
  if (stepTime !== null) {
    transport.seek(stepTime);
    transport.play();
  }
}

ui.wait.checked = wait.enabled;
ui.wait.addEventListener('change', () => {
  wait.enabled = ui.wait.checked;
  localStorage.setItem('waitMode', wait.enabled ? 'on' : 'off');
  wait.resetTo(transport.time);
});

// --- Hand colours (screen + LEDs) ---------------------------------------------

let handColors: HandColorChoice = loadHandColors();
for (const select of [ui.colorRight, ui.colorLeft]) {
  HAND_PALETTE.forEach((c, i) => select.add(new Option(c.name, String(i))));
}
ui.colorRight.value = String(handColors.right);
ui.colorLeft.value = String(handColors.left);

function applyHandColors(syncPi: boolean): void {
  falling.setHandColor('right', HAND_PALETTE[handColors.right].screen);
  falling.setHandColor('left', HAND_PALETTE[handColors.left].screen);
  if (syncPi && pi.canUseApi) {
    syncHandColorsToPi(pi, handColors).catch((err) => console.warn('Could not set the Pi hand colours:', err));
  }
}
for (const select of [ui.colorRight, ui.colorLeft]) {
  select.addEventListener('change', () => {
    handColors = { right: Number(ui.colorRight.value), left: Number(ui.colorLeft.value) };
    saveHandColors(handColors);
    applyHandColors(true);
  });
}
applyHandColors(true);
if (pi.connected && !pi.canUseApi) {
  const why = "Can't set the Pi's hand colours from an https page. Serve the app over http, or pick the same colours in the Pi's settings.";
  ui.colorRight.title = ui.colorLeft.title = why;
}

// --- Main loop: one clock, every view reads from it --------------------------

function frame(now: number): void {
  wait.sync(transport.time); // follow seeks and loop wraps
  pollMicrophone();
  transport.holdAt = wait.holdAt;
  const segments = transport.tick(now);
  const t = transport.time;

  // In wait mode you play the notes, so the synth doesn't.
  if (song && !wait.enabled) audio.play(song.notes, segments, transport.rate);
  falling.draw(t, transport.playing);
  if (pi.connected) leds.update(t);
  sheet.update(t);

  ui.time.textContent = `${formatTime(t)} / ${formatTime(transport.duration)}${transport.waiting ? ' · your turn' : ''}`;
  if (!seeking && transport.duration > 0) ui.seek.value = String(Math.round((t / transport.duration) * 1000));

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

loadSongUrl(`${import.meta.env.BASE_URL}demo.musicxml`)
  .then(setSong)
  .catch((err) => console.error('Could not load demo song', err));
