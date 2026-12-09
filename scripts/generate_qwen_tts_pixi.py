"""Batch generator for ANDREACALM™ AI 90 Italian voice clips via local PIXI Qwen3-TTS.

Uses Option B (loads Qwen3-TTS-12Hz-1.7B-VoiceDesign-4bit once on macOS Metal),
applies clean DSP silence-gap tightening (eliminating unnatural mid-sentence pauses
with cosine crossfades) and encodes to lightweight AAC .m4a via macOS /usr/bin/afconvert.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import subprocess
import sys
import tempfile
import time
import wave
from dataclasses import dataclass

import numpy as np

MODEL_PATH = (
    "/Users/Shared/PIXI/.cache/models/"
    "Qwen3-TTS-12Hz-1.7B-VoiceDesign-4bit/"
    "5c390979e4b93af5f2932f90742ca99c7dd04687"
)
REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
VU_JSON = REPO_ROOT / "src/data/vuPhrases.json"
ZEN_JSON = REPO_ROOT / "src/data/zenSessions.json"
MANIFEST_JSON = REPO_ROOT / "scripts/tts_pronunciation_manifest.json"
AUDIO_ROOT = REPO_ROOT / "public/audio"

VU_SEED = 303691894
ZEN_SEED = 909101


@dataclass(frozen=True)
class ClipSpec:
    clip_id: str
    group: str  # "vu" | "zen"
    text: str
    rel_m4a: str
    seed: int
    instruct: str
    max_pause_ms: int
    target_pause_ms: int


def normalize_tts_text(raw: str) -> str:
    """Replace colons that trigger overly long breaks in Qwen3-TTS with light commas."""
    cleaned = raw.replace(": ", ", ").replace(" — ", ", ").strip()
    return cleaned


def tighten_pauses_and_normalize(
    audio: np.ndarray,
    sr: int,
    max_pause_ms: int,
    target_pause_ms: int,
) -> np.ndarray:
    """Trim leading/trailing dead air and cap internal silence gaps smoothly."""
    arr = np.asarray(audio, dtype=np.float32).squeeze()
    if arr.size == 0:
        return arr

    # Envelope in 10ms frames
    frame_len = max(1, int(sr * 0.010))
    n_frames = len(arr) // frame_len
    if n_frames < 4:
        return arr

    frames = arr[: n_frames * frame_len].reshape(n_frames, frame_len)
    rms = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
    thresh = 0.0085  # ~ -41.4 dBFS
    is_silent = rms < thresh

    # Find speech start/end frames
    voiced = np.where(~is_silent)[0]
    if voiced.size == 0:
        return arr
    pad_edge = 4  # 40ms
    start_f = max(0, int(voiced[0]) - pad_edge)
    end_f = min(n_frames, int(voiced[-1]) + pad_edge + 1)

    max_sil_frames = max(4, int(max_pause_ms / 10))
    target_sil_frames = max(2, int(target_pause_ms / 10))
    xfade_len = min(int(sr * 0.012), frame_len * 2)

    chunks: list[np.ndarray] = []
    f = start_f
    seg_start = start_f
    while f < end_f:
        if is_silent[f]:
            sil_start = f
            while f < end_f and is_silent[f]:
                f += 1
            sil_len = f - sil_start
            if sil_len > max_sil_frames:
                keep_left = target_sil_frames // 2
                keep_right = target_sil_frames - keep_left
                left_end = min(end_f, sil_start + keep_left)
                chunks.append(arr[seg_start * frame_len : left_end * frame_len])
                seg_start = max(left_end, f - keep_right)
        else:
            f += 1

    if seg_start < end_f:
        chunks.append(arr[seg_start * frame_len : end_f * frame_len])

    if not chunks:
        out = arr[start_f * frame_len : end_f * frame_len]
    elif len(chunks) == 1:
        out = chunks[0]
    else:
        out = chunks[0].copy()
        for nxt in chunks[1:]:
            if len(out) > xfade_len and len(nxt) > xfade_len and xfade_len > 0:
                t = np.linspace(0.0, np.pi, xfade_len, dtype=np.float32)
                w_out = 0.5 * (1.0 + np.cos(t))
                w_in = 1.0 - w_out
                overlap = out[-xfade_len:] * w_out + nxt[:xfade_len] * w_in
                out = np.concatenate([out[:-xfade_len], overlap, nxt[xfade_len:]])
            else:
                out = np.concatenate([out, nxt])

    # Gentle peak normalize to -1.5 dBFS (0.84)
    peak = float(np.max(np.abs(out))) if out.size > 0 else 0.0
    if peak > 1e-4:
        gain = min(4.0, 0.84 / peak)
        out = np.clip(out * gain, -1.0, 1.0)
    return out


def save_wav_pcm16(path: pathlib.Path, audio_arr: np.ndarray, sample_rate: int) -> None:
    arr = np.clip(np.asarray(audio_arr, dtype=np.float32).squeeze(), -1.0, 1.0)
    pcm16 = (arr * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm16.tobytes())


def encode_m4a(wav_path: pathlib.Path, m4a_path: pathlib.Path) -> None:
    m4a_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "/usr/bin/afconvert",
            "-f",
            "m4af",
            "-d",
            "aac",
            "-b",
            "64000",
            str(wav_path),
            str(m4a_path),
        ],
        check=True,
    )


def load_all_clips(only: str) -> list[ClipSpec]:
    manifest: dict[str, dict[str, str]] = json.loads(
        MANIFEST_JSON.read_text(encoding="utf-8")
    )
    clips: list[ClipSpec] = []
    if only in ("all", "vu"):
        vu_data = json.loads(VU_JSON.read_text(encoding="utf-8"))
        for item in vu_data:
            cid = str(item["id"])
            if cid not in manifest:
                raise KeyError(f"Missing {cid} in {MANIFEST_JSON}")
            rel = str(item["audioFile"])
            if rel.endswith(".mp3"):
                rel = rel[:-4] + ".m4a"
            clips.append(
                ClipSpec(
                    clip_id=cid,
                    group="vu",
                    text=str(manifest[cid]["ttsText"]),
                    rel_m4a=rel,
                    seed=VU_SEED,
                    instruct=str(manifest[cid]["ttsInstruct"]),
                    max_pause_ms=340,
                    target_pause_ms=190,
                )
            )

    if only in ("all", "zen"):
        zen_data = json.loads(ZEN_JSON.read_text(encoding="utf-8"))
        for session in zen_data:
            for slot_name in ("open", "mid", "end"):
                for variant in session["slots"][slot_name]["variants"]:
                    cid = str(variant["id"])
                    if cid not in manifest:
                        raise KeyError(f"Missing {cid} in {MANIFEST_JSON}")
                    rel = str(variant["audioFile"])
                    if rel.endswith(".mp3"):
                        rel = rel[:-4] + ".m4a"
                    clips.append(
                        ClipSpec(
                            clip_id=cid,
                            group="zen",
                            text=str(manifest[cid]["ttsText"]),
                            rel_m4a=rel,
                            seed=ZEN_SEED,
                            instruct=str(manifest[cid]["ttsInstruct"]),
                            max_pause_ms=400,
                            target_pause_ms=230,
                        )
                    )
    return clips


def main() -> int:
    parser = argparse.ArgumentParser(description="Batch generate ANDREACALM TTS via PIXI Qwen3-TTS")
    parser.add_argument("--only", choices=["all", "vu", "zen"], default="all")
    parser.add_argument("--skip-existing", action="store_true")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()

    clips = load_all_clips(args.only)
    if args.limit > 0:
        clips = clips[: args.limit]

    import mlx.core as mx
    from mlx_audio.tts.utils import load_model

    mx.set_memory_limit(8 * 1024**3)
    t0 = time.time()
    print(f"Loading Qwen3-TTS model ({len(clips)} clips queued)...", flush=True)
    model = load_model(MODEL_PATH)
    print(f"Model loaded in {time.time() - t0:.1f}s", flush=True)

    generated = 0
    skipped = 0
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_wav = pathlib.Path(tmpdir) / "tmp.wav"
        for idx, clip in enumerate(clips, start=1):
            out_m4a = AUDIO_ROOT / clip.rel_m4a
            if args.skip_existing and out_m4a.exists() and out_m4a.stat().st_size > 1024:
                skipped += 1
                continue

            mx.random.seed(clip.seed)
            t_start = time.time()
            prompt_text = clip.text
            results = list(
                model.generate_voice_design(
                    text=prompt_text,
                    instruct=clip.instruct,
                    language="Italian",
                    max_tokens=200,
                    verbose=False,
                    stream=False,
                )
            )
            if not results:
                print(f"WARN empty audio for {clip.clip_id}", file=sys.stderr, flush=True)
                continue

            res = results[0]
            sr = int(res.sample_rate)
            processed = tighten_pauses_and_normalize(
                np.array(res.audio),
                sr=sr,
                max_pause_ms=clip.max_pause_ms,
                target_pause_ms=clip.target_pause_ms,
            )
            save_wav_pcm16(tmp_wav, processed, sr)
            encode_m4a(tmp_wav, out_m4a)
            dur = len(processed) / sr
            kb = out_m4a.stat().st_size // 1024
            generated += 1
            print(
                f"[{idx:02d}/{len(clips):02d}] {clip.clip_id}: {dur:.2f}s ({kb}KB) in {time.time() - t_start:.1f}s",
                flush=True,
            )

    print(f"DONE: generated={generated}, skipped={skipped}, total_sec={time.time() - t0:.1f}s", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
