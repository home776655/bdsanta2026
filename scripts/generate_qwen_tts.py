#!/usr/bin/env python3
"""Batch Qwen3-TTS audio generator for ANDREACALM™ AI v2.3 (90 Italian clips).

Reads:
  - src/data/vuPhrases.json  (45 VU Meter warning/clipping/red phrases)
  - src/data/zenSessions.json (45 Zen slot cues: 5 modes × 3 slots × 3 variants)

Writes MP3 files (via ffmpeg if installed, otherwise WAV fallback) into:
  - public/audio/vu/<id>.mp3
  - public/audio/zen/<id>.mp3

Quickstart on your machine:
  1) Install dependencies (Python 3.10+, PyTorch, Qwen3-TTS, soundfile):
       pip install -U qwen-tts soundfile torch
     (Optional but recommended for MP3 export & -16 LUFS normalization: install ffmpeg)

  2) Preview all 90 planned clips without generating audio:
       python3 scripts/generate_qwen_tts.py --dry-run

  3) Generate all 90 clips with Qwen3-TTS (skipping files that already exist):
       python3 scripts/generate_qwen_tts.py --skip-existing

  4) Generate only VU or only Zen clips, with custom speaker / instruct:
       python3 scripts/generate_qwen_tts.py --only vu --speaker Serena \\
         --instruct "Voce calma, calda e pacata da studio tecnico, ritmo naturale."

  5) Or use a custom external CLI command backend:
       python3 scripts/generate_qwen_tts.py --backend command \\
         --command-template 'my-tts --text {text} --out {output_wav}'
"""

from __future__ import annotations

import argparse
import json
import shlex
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, Protocol

ClipGroup = Literal["vu", "zen"]
OnlyFilter = Literal["vu", "zen", "all"]
BackendType = Literal["qwen_tts", "command"]

DEFAULT_MODEL = "Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice"
DEFAULT_SPEAKER = "Serena"
DEFAULT_LANGUAGE = "Italian"
DEFAULT_INSTRUCT = (
    "Voce italiana calda, calma, pacata e rassicurante da mentor audio, "
    "dizione nitida e ritmo naturale."
)
DEFAULT_BITRATE = "128k"


@dataclass(frozen=True)
class AudioClipSpec:
    """Single audio clip specification loaded from JSON datasets."""

    clip_id: str
    group: ClipGroup
    text: str
    audio_file: str


class TtsBackend(Protocol):
    """Protocol implemented by TTS synthesis backends."""

    def synthesize_to_wav(self, clip: AudioClipSpec, wav_path: Path) -> None:
        """Synthesize `clip.text` to a WAV file at `wav_path`."""
        ...


class QwenTtsBackend:
    """Synthesizer backed by local `qwen_tts` (`Qwen3TTSModel`)."""

    def __init__(
        self,
        model_id: str,
        speaker: str,
        language: str,
        instruct: str,
        device: str,
    ) -> None:
        try:
            import soundfile as sf  # type: ignore[import-not-found]
            import torch  # type: ignore[import-not-found]
            from qwen_tts import Qwen3TTSModel  # type: ignore[import-not-found]
        except ImportError as exc:
            raise RuntimeError(
                "Pacchetti mancanti per --backend qwen_tts. "
                "Installa con: pip install -U qwen-tts soundfile torch"
            ) from exc

        self._sf = sf
        self._speaker = speaker
        self._language = language
        self._instruct = instruct

        resolved_device = device
        if resolved_device == "auto":
            if torch.cuda.is_available():
                resolved_device = "cuda:0"
            elif hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
                resolved_device = "mps"
            else:
                resolved_device = "cpu"

        dtype = torch.bfloat16 if resolved_device.startswith("cuda") else torch.float32
        print(
            f"[qwen_tts] Caricamento modello '{model_id}' su device='{resolved_device}'...",
            flush=True,
        )
        self._model = Qwen3TTSModel.from_pretrained(
            model_id,
            device_map=resolved_device,
            dtype=dtype,
        )

    def synthesize_to_wav(self, clip: AudioClipSpec, wav_path: Path) -> None:
        wavs: Any
        sample_rate: int
        if hasattr(self._model, "generate_custom_voice"):
            wavs, sample_rate = self._model.generate_custom_voice(
                text=clip.text,
                language=self._language,
                speaker=self._speaker,
                instruct=self._instruct or None,
            )
        elif hasattr(self._model, "generate_voice_design"):
            wavs, sample_rate = self._model.generate_voice_design(
                text=clip.text,
                language=self._language,
                instruct=self._instruct,
            )
        else:
            raise RuntimeError(
                "Il modello Qwen3-TTS caricato non espone "
                "`generate_custom_voice` né `generate_voice_design`."
            )

        audio_array = wavs[0] if isinstance(wavs, (list, tuple)) else wavs
        self._sf.write(str(wav_path), audio_array, int(sample_rate))


class CommandTtsBackend:
    """Synthesizer delegating to an external shell command template."""

    def __init__(self, command_template: str) -> None:
        if not command_template.strip():
            raise ValueError(
                "--command-template è obbligatorio quando usi --backend command."
            )
        self._template = command_template

    def synthesize_to_wav(self, clip: AudioClipSpec, wav_path: Path) -> None:
        formatted = self._template.format(
            text=shlex.quote(clip.text),
            output_wav=shlex.quote(str(wav_path)),
            id=shlex.quote(clip.clip_id),
            group=shlex.quote(clip.group),
        )
        args = shlex.split(formatted)
        result = subprocess.run(args, check=False, capture_output=True, text=True)
        if result.returncode != 0:
            raise RuntimeError(
                f"Comando TTS fallito (exit {result.returncode}): {result.stderr.strip()}"
            )
        if not wav_path.exists() or wav_path.stat().st_size == 0:
            raise RuntimeError(
                f"Il comando TTS non ha prodotto un file WAV valido in {wav_path}"
            )


def load_clips(project_root: Path, only: OnlyFilter) -> list[AudioClipSpec]:
    """Load VU and/or Zen clip specs from JSON datasets."""
    clips: list[AudioClipSpec] = []

    if only in ("vu", "all"):
        vu_path = project_root / "src" / "data" / "vuPhrases.json"
        vu_items: list[dict[str, Any]] = json.loads(vu_path.read_text(encoding="utf-8"))
        for item in vu_items:
            clips.append(
                AudioClipSpec(
                    clip_id=str(item["id"]),
                    group="vu",
                    text=str(item["text"]),
                    audio_file=str(item["audioFile"]),
                )
            )

    if only in ("zen", "all"):
        zen_path = project_root / "src" / "data" / "zenSessions.json"
        sessions: list[dict[str, Any]] = json.loads(zen_path.read_text(encoding="utf-8"))
        for session in sessions:
            slots: dict[str, dict[str, Any]] = session["slots"]
            for slot_name in ("open", "mid", "end"):
                slot = slots[slot_name]
                for variant in slot["variants"]:
                    clips.append(
                        AudioClipSpec(
                            clip_id=str(variant["id"]),
                            group="zen",
                            text=str(variant["text"]),
                            audio_file=str(variant["audioFile"]),
                        )
                    )

    return clips


def resolve_target_path(audio_root: Path, audio_file: str) -> Path:
    """Resolve `vu/vu-warn-01.mp3` safely inside `public/audio/`."""
    cleaned = audio_file.strip().lstrip("/")
    if cleaned.startswith("audio/"):
        cleaned = cleaned[len("audio/") :]
    return audio_root / cleaned


def convert_wav_to_mp3(
    ffmpeg_bin: str,
    wav_path: Path,
    mp3_path: Path,
    bitrate: str,
    loudnorm: bool,
) -> None:
    """Transcode a WAV file to mono 24kHz MP3 using ffmpeg."""
    mp3_path.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        ffmpeg_bin,
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(wav_path),
        "-ac",
        "1",
        "-ar",
        "24000",
    ]
    if loudnorm:
        cmd.extend(["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"])
    cmd.extend(["-codec:a", "libmp3lame", "-b:a", bitrate, str(mp3_path)])

    result = subprocess.run(cmd, check=False, capture_output=True, text=True)
    if result.returncode != 0:
        raise RuntimeError(f"ffmpeg ha fallito: {result.stderr.strip()}")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    """Parse CLI arguments."""
    parser = argparse.ArgumentParser(
        description="Genera le 90 clip audio italiane (45 VU + 45 Zen) con Qwen3-TTS.",
    )
    parser.add_argument(
        "--backend",
        choices=("qwen_tts", "command"),
        default="qwen_tts",
        help="Motore TTS da utilizzare (default: qwen_tts).",
    )
    parser.add_argument(
        "--model",
        default=DEFAULT_MODEL,
        help=f"Modello HuggingFace/locale Qwen3-TTS (default: {DEFAULT_MODEL}).",
    )
    parser.add_argument(
        "--speaker",
        default=DEFAULT_SPEAKER,
        help=f"Speaker Qwen3-TTS CustomVoice (default: {DEFAULT_SPEAKER}).",
    )
    parser.add_argument(
        "--language",
        default=DEFAULT_LANGUAGE,
        help=f"Lingua di sintesi (default: {DEFAULT_LANGUAGE}).",
    )
    parser.add_argument(
        "--instruct",
        default=DEFAULT_INSTRUCT,
        help="Istruzione prosodica/stilistica per Qwen3-TTS.",
    )
    parser.add_argument(
        "--device",
        default="auto",
        help="Device PyTorch: auto, cpu, cuda:0, mps (default: auto).",
    )
    parser.add_argument(
        "--command-template",
        default="",
        help=(
            "Template comando per --backend command. Placeholder supportati: "
            "{text}, {output_wav}, {id}, {group}."
        ),
    )
    parser.add_argument(
        "--only",
        choices=("vu", "zen", "all"),
        default="all",
        help="Genera solo VU, solo Zen oppure entrambi (default: all).",
    )
    parser.add_argument(
        "--skip-existing",
        action="store_true",
        help="Salta le clip già presenti e non vuote in public/audio/.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Mostra le clip pianificate senza caricare il modello né scrivere file.",
    )
    parser.add_argument(
        "--bitrate",
        default=DEFAULT_BITRATE,
        help=f"Bitrate MP3 per ffmpeg (default: {DEFAULT_BITRATE}).",
    )
    parser.add_argument(
        "--loudnorm",
        action="store_true",
        help="Applica normalizzazione EBU R128 (-16 LUFS, -1.5 dBTP) via ffmpeg.",
    )
    parser.add_argument(
        "--project-root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Percorso radice del repository (rilevato automaticamente di default).",
    )
    return parser.parse_args(argv)


def build_backend(args: argparse.Namespace) -> TtsBackend:
    """Instantiate the requested TTS backend."""
    backend_type: BackendType = args.backend
    if backend_type == "qwen_tts":
        return QwenTtsBackend(
            model_id=args.model,
            speaker=args.speaker,
            language=args.language,
            instruct=args.instruct,
            device=args.device,
        )
    return CommandTtsBackend(command_template=args.command_template)


def main(argv: list[str] | None = None) -> int:
    """CLI entrypoint."""
    args = parse_args(argv)
    project_root: Path = args.project_root.resolve()
    audio_root = project_root / "public" / "audio"

    clips = load_clips(project_root, only=args.only)
    if not clips:
        print("Nessuna clip trovata nei dataset.", file=sys.stderr)
        return 1

    ffmpeg_bin = shutil.which("ffmpeg")
    if args.dry_run:
        print(
            f"[DRY-RUN] Clip selezionate: {len(clips)} "
            f"(backend={args.backend}, ffmpeg={'OK' if ffmpeg_bin else 'fallback WAV'})"
        )
        for idx, clip in enumerate(clips, start=1):
            target = resolve_target_path(audio_root, clip.audio_file)
            if not ffmpeg_bin:
                target = target.with_suffix(".wav")
            exists_mark = "EXISTS" if target.exists() and target.stat().st_size > 0 else "NEW"
            print(f"  {idx:02d}/{len(clips)} [{clip.group.upper()}] {exists_mark:6s} -> {target}")
            print(f"      {clip.text}")
        return 0

    if not ffmpeg_bin:
        print(
            "[WARN] ffmpeg non trovato nel PATH: i file verranno salvati come fallback .wav.",
            file=sys.stderr,
        )

    pending: list[tuple[AudioClipSpec, Path]] = []
    skipped = 0
    for clip in clips:
        mp3_target = resolve_target_path(audio_root, clip.audio_file)
        wav_target = mp3_target.with_suffix(".wav")
        effective_target = mp3_target if ffmpeg_bin else wav_target
        if (
            args.skip_existing
            and effective_target.exists()
            and effective_target.stat().st_size > 0
        ):
            skipped += 1
            continue
        pending.append((clip, mp3_target))

    print(
        f"Totale clip: {len(clips)} | Da generare: {len(pending)} | Saltate: {skipped}",
        flush=True,
    )
    if not pending:
        return 0

    try:
        backend = build_backend(args)
    except Exception as exc:  # noqa: BLE001
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1

    generated = 0
    with tempfile.TemporaryDirectory(prefix="andreacalm_tts_") as tmp_dir:
        tmp_root = Path(tmp_dir)
        for idx, (clip, mp3_target) in enumerate(pending, start=1):
            tmp_wav = tmp_root / f"{clip.clip_id}.wav"
            print(f"[{idx}/{len(pending)}] {clip.group.upper()} {clip.clip_id}...", flush=True)
            backend.synthesize_to_wav(clip, tmp_wav)

            if ffmpeg_bin:
                convert_wav_to_mp3(
                    ffmpeg_bin=ffmpeg_bin,
                    wav_path=tmp_wav,
                    mp3_path=mp3_target,
                    bitrate=args.bitrate,
                    loudnorm=args.loudnorm,
                )
                tmp_wav.unlink(missing_ok=True)
            else:
                wav_target = mp3_target.with_suffix(".wav")
                wav_target.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(tmp_wav), str(wav_target))
            generated += 1

    print(f"Completato: {generated} file generati in {audio_root}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
