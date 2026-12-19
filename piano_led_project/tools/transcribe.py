"""
Transcribe a solo piano recording to MIDI: notes, per-note velocity and
sustain pedal. Uses ByteDance's high-resolution piano transcription model
(Kong et al. 2020, model weights CC BY 4.0).

Usage:
    python tools/transcribe.py recording.mp3              -> recording.mid
    python tools/transcribe.py recording.mp3 out.mid
    python tools/transcribe.py recording.mp3 --cpu        (force CPU)

Then open BOTH files in the app (select them together) to watch the
recording with falling notes in sync.

This wraps the piano_transcription_inference package and fixes two things
that break it on Windows / recent PyTorch: it downloads the model itself
(the package shells out to `wget`) and verifies it by checksum.
"""

import argparse
import hashlib
import sys
import urllib.request
from pathlib import Path

MODEL_URL = (
    "https://zenodo.org/api/records/4034264/files/"
    "CRNN_note_F1=0.9677_pedal_F1=0.9186.pth/content"
)
MODEL_MD5 = "22b961b77c1878239fec963362097045"
MODEL_SIZE = 171_966_578
# Same location the package uses, so a model it downloaded is reused.
MODEL_PATH = Path.home() / "piano_transcription_inference_data" / "note_F1=0.9677_pedal_F1=0.9186.pth"


def md5_of(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_model() -> None:
    if MODEL_PATH.exists() and MODEL_PATH.stat().st_size == MODEL_SIZE and md5_of(MODEL_PATH) == MODEL_MD5:
        return
    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = MODEL_PATH.with_suffix(".download")
    print(f"Downloading the transcription model (~165 MB, one time only) to {MODEL_PATH.parent}")

    def progress(blocks: int, block_size: int, total: int) -> None:
        done = min(blocks * block_size, total or MODEL_SIZE)
        print(f"\r  {done / 1e6:6.1f} / {(total or MODEL_SIZE) / 1e6:.1f} MB", end="", flush=True)

    urllib.request.urlretrieve(MODEL_URL, tmp, progress)
    print()
    if md5_of(tmp) != MODEL_MD5:
        tmp.unlink(missing_ok=True)
        sys.exit("The downloaded model failed its checksum. Please run the script again.")
    tmp.replace(MODEL_PATH)


def main() -> None:
    parser = argparse.ArgumentParser(description="Transcribe a solo piano recording to MIDI.")
    parser.add_argument("audio", type=Path, help="recording to transcribe (mp3, wav, flac, ...)")
    parser.add_argument("output", type=Path, nargs="?", help="MIDI file to write (default: next to the recording)")
    parser.add_argument("--cpu", action="store_true", help="use the CPU even if an NVIDIA GPU is available")
    args = parser.parse_args()

    if not args.audio.exists():
        sys.exit(f"File not found: {args.audio}")
    output = args.output or args.audio.with_suffix(".mid")

    # Imported here so `--help` works before the heavy packages are installed.
    import librosa
    import torch
    from piano_transcription_inference import PianoTranscription, sample_rate

    ensure_model()

    # The 2020 checkpoint predates PyTorch's safe-loading default. Try the
    # safe loader first; fall back only for this file, whose checksum we
    # verified above.
    original_load = torch.load

    def load(*a, **kw):
        if "weights_only" in kw:
            return original_load(*a, **kw)
        try:
            return original_load(*a, weights_only=True, **kw)
        except Exception:
            return original_load(*a, weights_only=False, **kw)

    torch.load = load

    device = "cuda" if torch.cuda.is_available() and not args.cpu else "cpu"
    print(f"Loading {args.audio.name} ...")
    audio, _ = librosa.load(str(args.audio), sr=sample_rate, mono=True)
    minutes = len(audio) / sample_rate / 60
    print(f"Transcribing {minutes:.1f} min of audio on {device.upper()}"
          + (" (this can take a few minutes per minute of audio)" if device == "cpu" else ""))

    transcriber = PianoTranscription(device=device, checkpoint_path=str(MODEL_PATH))
    transcriber.transcribe(audio, str(output))
    print(f"Done: {output}")


if __name__ == "__main__":
    main()
