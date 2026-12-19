# Play along with a real recording

Hear a specific pianist's performance while the falling notes (and later your
LEDs) follow along:

1. **Transcribe** the recording to MIDI once, on your PC (this guide).
2. **Open both files** in the app. The recording is what you hear; the MIDI
   drives the falling notes and the on-screen keyboard.

The MIDI comes from the recording itself, so their timing already matches.

## What you get, and what you don't

- **Captured:** which notes, exact timing (rubato, rolled chords), a velocity for
  every note (so voicing: a melody note louder than the chord under it), and the
  sustain pedal.
- **Estimated, not exact:** velocities are inferred from the audio, so they're
  relative to how loud that recording is. Quiet inner notes in dense chords are
  the most likely to be missed or misjudged.
- **The sound** is the recording itself, so you hear the pianist's actual
  instrument and hall. The MIDI has no sound of its own.

Best results: studio recordings of solo piano. Live recordings with applause,
heavy reverb or other instruments transcribe worse.

## One-time setup

You need Python 3.10 or newer (`python --version`). From the project folder,
in PowerShell:

```powershell
python -m venv .venv-transcribe
.venv-transcribe\Scripts\activate
pip install -r tools/requirements.txt
```

This installs PyTorch (CPU version, roughly 200–300 MB) and the transcription
package. The first transcription also downloads the model (~165 MB) to
`%USERPROFILE%\piano_transcription_inference_data`.

**Optional, NVIDIA GPU:** transcription is much faster on a GPU. Install the CUDA
build of PyTorch with the command from https://pytorch.org/get-started/locally/
(choose pip + your CUDA version), then the script uses it automatically.

## Transcribe a recording

```powershell
.venv-transcribe\Scripts\activate          # once per terminal window
python tools/transcribe.py "C:\Music\Chopin Ballade 1.mp3"
```

This writes `Chopin Ballade 1.mid` next to the recording. On a CPU expect a few
minutes of processing per minute of music.

- **MP3, WAV, FLAC, OGG** work directly.
- **M4A/AAC** need FFmpeg (`winget install ffmpeg`), or convert to MP3/WAV first.

## Play it in the app

1. `npm run dev`, open the app.
2. Click **Open files** and select **both** the recording and its `.mid`
   (Ctrl+click the second one).
3. Press Play. The recording plays; the built-in synth switches off automatically
   (tick **Synth** if you want both).

You can also open just a recording to add it to the song that's already loaded.

**Controls while a recording is loaded:**

- **Speed** slows the recording down without changing its pitch.
- **Loop A/B** loops a passage of the recording.
- **Sync (ms):** if the falling notes land before you hear them, increase it;
  if they land after, decrease it. Transcriptions are usually already in sync;
  this is mainly for a MIDI from a different source or Bluetooth headphone lag.
- The checkbox with the file name mutes the recording.

## Sheet music

A transcribed MIDI shows falling notes only. Showing the score in sync with a
performance needs the score (MusicXML) *and* an alignment of the performance's
timing to it, which is on the roadmap.

## Copyright

Commercial recordings are fine for your own practice. Don't bundle them, or MIDI
transcribed from them, into a published version of this app.
