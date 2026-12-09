"""Batch generator for ANDREA DSP 90 Italian voice clips via local PIXI VoxCPM2 (8-bit).

Engine chosen after the M6 comparative test (Engine B).
- Voice consistency: zero-shot cloning from the approved reference clips
  (one reference per personality: VU Meter / Zen), fixed seed per group.
- Text: phonetic Italian `ttsText` from scripts/tts_pronunciation_manifest.json
  (display text in src/data/*.json stays untouched).
- Mastering: edge trim, unnatural-pause capping, category loudness
  (-16 dBFS VU, -19 dBFS Zen), soft peak limiter (-1 dBFS), AAC 64k .m4a.

Usage (Metal requires running outside the sandbox):
  /Users/Shared/PIXI/.venv/bin/python scripts/generate_voxcpm_tts.py [--only vu|zen|all] [--limit N] [--skip-existing]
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

import numpy as np

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
VU_JSON = REPO_ROOT / "src/data/vuPhrases.json"
ZEN_JSON = REPO_ROOT / "src/data/zenSessions.json"
ZEN_ABORT_JSON = REPO_ROOT / "src/data/zenAbortPhrases.json"
MANIFEST_JSON = REPO_ROOT / "scripts/tts_pronunciation_manifest.json"
AUDIO_ROOT = REPO_ROOT / "public/audio"
REF_DIR = REPO_ROOT / "scripts/voice_refs"

VOXCPM_PATH = "/Users/Shared/PIXI/.cache/models/voxcpm2-8bit"

GROUPS = {
    "vu": {
        "seed": 303691894,
        "ref_text": "Attenzione: il VU Meter segnala entusiasmo in rapida salita. Consigliato meno tre decibel.",
        "loud_db": -16.0,
        "max_sil": 34,
        "tgt_sil": 19,
    },
    "zen": {
        "seed": 420202,
        "ref_text": "Sistema in avvio. Appoggia le spalle e segui il cerchio.",
        "loud_db": -17.0,
        "max_sil": 34,
        "tgt_sil": 19,
    },
}


def master_audio(audio: np.ndarray, sr: int, group: str) -> np.ndarray:
    """Trim edges, cap unnatural pauses, normalize category loudness, soft-limit peaks."""
    cfg = GROUPS[group]
    arr = np.asarray(audio, dtype=np.float32).squeeze()
    if arr.size == 0:
        return arr
    arr = arr - float(np.mean(arr))

    frame_len = max(1, int(sr * 0.010))
    n_frames = len(arr) // frame_len
    if n_frames >= 4:
        frames = arr[: n_frames * frame_len].reshape(n_frames, frame_len)
        rms_f = np.sqrt(np.mean(frames * frames, axis=1) + 1e-12)
        is_sil = rms_f < 0.0063  # ~ -44 dBFS
        voiced = np.where(~is_sil)[0]
        if voiced.size > 0:
            start_f = max(0, int(voiced[0]) - 3)
            end_f = min(n_frames, int(voiced[-1]) + 4)
            max_sil = int(cfg["max_sil"])
            tgt_sil = int(cfg["tgt_sil"])
            xfade = min(int(sr * 0.012), frame_len * 2)
            chunks: list[np.ndarray] = []
            f = start_f
            seg_start = start_f
            while f < end_f:
                if is_sil[f]:
                    s0 = f
                    while f < end_f and is_sil[f]:
                        f += 1
                    if f - s0 > max_sil:
                        kl = tgt_sil // 2
                        kr = tgt_sil - kl
                        le = min(end_f, s0 + kl)
                        chunks.append(arr[seg_start * frame_len : le * frame_len])
                        seg_start = max(le, f - kr)
                else:
                    f += 1
            if seg_start < end_f:
                chunks.append(arr[seg_start * frame_len : end_f * frame_len])
            if len(chunks) == 1:
                arr = chunks[0].copy()
            elif len(chunks) > 1:
                out = chunks[0].copy()
                for nxt in chunks[1:]:
                    if len(out) > xfade and len(nxt) > xfade and xfade > 0:
                        t = np.linspace(0.0, np.pi, xfade, dtype=np.float32)
                        wo = 0.5 * (1.0 + np.cos(t))
                        out = np.concatenate(
                            [out[:-xfade], out[-xfade:] * wo + nxt[:xfade] * (1.0 - wo), nxt[xfade:]]
                        )
                    else:
                        out = np.concatenate([out, nxt])
                arr = out

    active = arr[np.abs(arr) > 0.01]
    src = active if active.size > 0 else arr
    cur_rms = float(np.sqrt(np.mean(src * src) + 1e-12))
    target_rms = 10.0 ** (float(cfg["loud_db"]) / 20.0)
    if cur_rms > 1e-5:
        arr = arr * min(6.0, target_rms / cur_rms)

    ceiling = 0.891  # -1 dBFS
    arr = ceiling * np.tanh(arr / ceiling)
    return np.clip(arr, -1.0, 1.0)


def save_wav(path: pathlib.Path, arr: np.ndarray, sr: int) -> None:
    pcm16 = (np.clip(arr, -1.0, 1.0) * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(pcm16.tobytes())


def encode_m4a(wav_path: pathlib.Path, m4a_path: pathlib.Path) -> None:
    m4a_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        ["/usr/bin/afconvert", "-f", "m4af", "-d", "aac", "-b", "64000", str(wav_path), str(m4a_path)],
        check=True,
    )


def load_clips(only: str, manifest: dict[str, dict[str, str]]) -> list[tuple[str, str, str, str]]:
    """Return (clip_id, group, tts_text, rel_m4a)."""
    clips: list[tuple[str, str, str, str]] = []

    def rel(audio_file: str) -> str:
        return audio_file[:-4] + ".m4a" if audio_file.endswith(".mp3") else audio_file

    if only in ("all", "vu"):
        for item in json.loads(VU_JSON.read_text(encoding="utf-8")):
            cid = str(item["id"])
            clips.append((cid, "vu", manifest[cid]["ttsText"], rel(str(item["audioFile"]))))
    if only in ("all", "zen"):
        for session in json.loads(ZEN_JSON.read_text(encoding="utf-8")):
            for slot in ("open", "mid", "end"):
                for v in session["slots"][slot]["variants"]:
                    cid = str(v["id"])
                    clips.append((cid, "zen", manifest[cid]["ttsText"], rel(str(v["audioFile"]))))
    if only in ("all", "zen-abort"):
        if ZEN_ABORT_JSON.exists():
            for item in json.loads(ZEN_ABORT_JSON.read_text(encoding="utf-8")):
                cid = str(item["id"])
                clips.append((cid, "vu", manifest[cid]["ttsText"], rel(str(item["audioFile"]))))
    return clips


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate ANDREA DSP voices with VoxCPM2")
    parser.add_argument("--only", choices=["all", "vu", "zen", "zen-abort"], default="all")
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--skip-existing", action="store_true")
    args = parser.parse_args()

    manifest: dict[str, dict[str, str]] = json.loads(MANIFEST_JSON.read_text(encoding="utf-8"))
    clips = load_clips(args.only, manifest)
    if args.limit > 0:
        clips = clips[: args.limit]

    refs: dict[str, tuple[str, str]] = {}
    for group, cfg in GROUPS.items():
        ref_wav = REF_DIR / f"ref_{group}.wav"
        if not ref_wav.exists():
            print(f"ERROR missing reference voice {ref_wav}", file=sys.stderr)
            return 1
        refs[group] = (str(ref_wav), str(cfg["ref_text"]))

    import mlx.core as mx
    from mlx_audio.tts.utils import load_model

    mx.set_memory_limit(8 * 1024**3)
    t0 = time.time()
    print(f"Loading VoxCPM2 ({len(clips)} clips queued)...", flush=True)
    model = load_model(VOXCPM_PATH)
    print(f"Model loaded in {time.time() - t0:.1f}s", flush=True)

    done = 0
    skipped = 0
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_wav = pathlib.Path(tmpdir) / "tmp.wav"
        for idx, (cid, group, text, rel_m4a) in enumerate(clips, start=1):
            out_m4a = AUDIO_ROOT / rel_m4a
            if args.skip_existing and out_m4a.exists() and out_m4a.stat().st_size > 1024:
                skipped += 1
                continue
            mx.random.seed(int(GROUPS[group]["seed"]))
            ref_audio, ref_text = refs[group]
            ts = time.time()
            results = list(model.generate(text=text, ref_audio=ref_audio, ref_text=ref_text, verbose=False))
            if not results:
                print(f"WARN empty audio for {cid}", file=sys.stderr, flush=True)
                continue
            res = results[0]
            sr = int(res.sample_rate)
            processed = master_audio(np.array(res.audio), sr, group)
            save_wav(tmp_wav, processed, sr)
            encode_m4a(tmp_wav, out_m4a)
            done += 1
            print(
                f"[{idx:02d}/{len(clips):02d}] {cid}: {len(processed) / sr:.2f}s "
                f"({out_m4a.stat().st_size // 1024}KB) in {time.time() - ts:.1f}s",
                flush=True,
            )

    print(f"DONE: generated={done}, skipped={skipped}, total_sec={time.time() - t0:.1f}s", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
