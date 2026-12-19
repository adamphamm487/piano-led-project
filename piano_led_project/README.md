# Piano Visualizer

A web app that shows **falling notes** and **sheet music** in sync, driven by one shared timeline.

## Run

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # typecheck + production build into dist/
```

A demo score (`public/demo.musicxml`, *Twinkle Twinkle*, traditional) loads on startup.
Use **Open files** to load `.mid`, `.midi`, `.xml`, `.musicxml` or compressed `.mxl`. Press **Space** to play or pause.

### Connect to the piano

With [Piano LED Visualizer](https://github.com/onlaj/Piano-LED-Visualizer) on a
Raspberry Pi, the LEDs light the song's notes in your hand colours and your
playing shows on screen. Setup takes a few minutes in the Pi's web interface,
no SSH: see [docs/raspberry-pi.md](docs/raspberry-pi.md). No Pi yet? `npm run sim`
opens a simulator with a virtual LED strip.

### Wait mode

With **Wait** on, the song stops at each note or chord until you play it, then
moves on. Wrong notes are ignored. While paused, playing the next notes starts
the song. The synth stays quiet in wait mode, since you're playing the notes.

### Play an acoustic piano (microphone)

Tick **🎤 Mic** (it turns Wait on). The app listens for the notes the song is
waiting for and moves on when it hears them, chords included. It only checks
the expected notes, which is far more reliable than recognising any note, so it
can't tell you *which* wrong note you played. Tips:

- The green bar shows the mic level; the notes it heard appear next to it.
- Lower the slider if the song moves on without you; raise it if your notes are missed.
- Use headphones for the synth or a recording, or the mic hears those too.
- The browser allows the mic on `localhost` or https only, not `http://<ip>`.
- Known gap: when a chord has an octave (C3 + C4), playing only the lower note
  may count for both.

### Play with your computer keyboard

Rows **Z–/** (from C3) and **Q–]** (from C4) are piano keys, with the black keys on
the row above each. **← →** shift the octave. Toggle it with ⌨ in the toolbar.

### Play along with a real recording

Open an audio recording (MP3, WAV, FLAC, ...) together with its MIDI to hear the
recording while the falling notes follow it. The recording becomes the clock.
To get a MIDI from any piano recording, see
[docs/transcribing-recordings.md](docs/transcribing-recordings.md) (`tools/transcribe.py`).

## Architecture

```
 MIDI file ──► fromMidi.ts ─────┐
                                ├──► Song { notes: Note[], tempoMap, musicXml? }
 MusicXML ──► fromMusicXml.ts ──┘                 │
                                                  ▼
                 Transport (the only clock: time, rate, loop)
                    │              │               │
                    ▼              ▼               ▼
            FallingNotesView  SheetMusicView   AudioEngine
              (canvas)          (OSMD cursor)    (Tone.js)
```

| File | Role |
|---|---|
| `src/model/types.ts` | `Note`, `Song` and `TempoMap` (quarter notes ↔ seconds, handles tempo changes) |
| `src/model/fromMidi.ts` | MIDI → `Song` via `@tonejs/midi`. 2 tracks = right/left hand |
| `src/model/fromMxl.ts` | Unzips `.mxl` and returns the score's MusicXML text |
| `src/model/fromMusicXml.ts` | MusicXML → `Song`. Staff 1 = right hand, staff 2 = left hand |
| `src/transport.ts` | Play, pause, seek, speed, A/B loop. Follows an attached recording as master clock. `tick()` returns the time ranges played this frame |
| `src/input/noteDetector.ts` | Hears expected notes in a mic spectrum: harmonic energy, attack, octave checks |
| `src/pi/` | Raspberry Pi connection: message format, bridge (via the Pi's Practice page), LED driver, hand colours |
| `tools/transcribe.py` | Piano recording → MIDI (notes, velocity, pedal), run on your PC |
| `src/views/fallingNotes.ts` | 88-key canvas renderer |
| `src/views/sheetMusic.ts` | Renders once with OSMD, records each cursor step's time, then only moves the cursor |
| `src/audio.ts` | PolySynth playback of the notes in each played time range |
| `src/main.ts` | Wiring and the single `requestAnimationFrame` loop |

Rules that keep this maintainable:
- Views consume `Song`, never raw file formats.
- Nothing keeps its own time: everything reads `transport.time`.
- OSMD renders once per song; per frame we only move the cursor, and only when the step changes.

## Known limitations

- Repeats are not unrolled: the score plays straight through as written.
- MIDI files show falling notes only; there's no sheet music from MIDI yet.
- Synth sound, not a piano.

## Roadmap

- [ ] Piano samples (`Tone.Sampler`, Salamander samples) instead of the synth
- [ ] Click a measure in the sheet to seek; show the loop range on the sheet
- [ ] Hand toggles (mute or hide left/right hand, on screen and LEDs)
- [ ] Web MIDI input when not running on the Pi (piano plugged into this computer)
- [ ] Align a performance (recording/MIDI) to its MusicXML score so the sheet follows rubato
- [ ] Unroll repeats (both in the parser and in the cursor mapping)
- [ ] Best-effort sheet music from MIDI
