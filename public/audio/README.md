# Guida Audio Qwen TTS & Musica Ambient — `public/audio/` (v2.3)

Questa cartella ospita i file audio locali della console **ANDREACALM™ AI v2.3**:
- **90 clip vocali Qwen3-TTS** (`45` VU Meter + `45` Zen)
- **8 tracce ambient random** generate con **Google Flow Music** per il sottofondo Zen

L’app funziona completamente anche **senza file audio** in questa cartella:
- le voci usano automaticamente il fallback su `window.speechSynthesis` (`it-IT`);
- la musica ambient si disattiva silenziosamente (`available: false`) finché non aggiungi almeno un file in `public/audio/music/`.

---

## 1. Struttura & Naming Convention (v2.3)

```text
public/audio/
├── vu/
│   ├── vu-warn-01.mp3 ... vu-warn-15.mp3   (15 frasi Gialla — Headroom Warning)
│   ├── vu-clip-01.mp3 ... vu-clip-15.mp3   (15 frasi Arancione — Soft Clipping)
│   └── vu-red-01.mp3  ... vu-red-15.mp3    (15 frasi Rossa — Hard Limiter)
├── zen/
│   ├── zen-boot-open-1.mp3 ... zen-boot-end-3.mp3   (9 clip — Morning Boot)
│   ├── zen-meet-open-1.mp3 ... zen-meet-end-3.mp3   (9 clip — Pre-Meeting Buffer)
│   ├── zen-cool-open-1.mp3 ... zen-cool-end-3.mp3   (9 clip — Emergency Cooling)
│   ├── zen-inc-open-1.mp3  ... zen-inc-end-3.mp3    (9 clip — Incremental Peace)
│   └── zen-sw-open-1.mp3   ... zen-sw-end-3.mp3     (9 clip — Smart Working Reset)
└── music/
    ├── ambient-01.mp3 ... ambient-08.mp3            (8 tracce ambient Google Flow Music)
```

### Tabella completa dei set audio

| Cartella | Pattern / File | Quantità | Sorgente JSON |
| --- | --- | ---: | --- |
| **VU Meter — Gialla** | `public/audio/vu/vu-warn-01.mp3` … `vu-warn-15.mp3` | 15 | `src/data/vuPhrases.json` (`band: "warn"`) |
| **VU Meter — Arancione** | `public/audio/vu/vu-clip-01.mp3` … `vu-clip-15.mp3` | 15 | `src/data/vuPhrases.json` (`band: "clip"`) |
| **VU Meter — Rossa** | `public/audio/vu/vu-red-01.mp3` … `vu-red-15.mp3` | 15 | `src/data/vuPhrases.json` (`band: "red"`) |
| **Zen — Morning Boot** | `public/audio/zen/zen-boot-{open,mid,end}-{1..3}.mp3` | 9 | `src/data/zenSessions.json` (`morning-boot`) |
| **Zen — Pre-Meeting Buffer** | `public/audio/zen/zen-meet-{open,mid,end}-{1..3}.mp3` | 9 | `src/data/zenSessions.json` (`pre-meeting-buffer`) |
| **Zen — Emergency Cooling** | `public/audio/zen/zen-cool-{open,mid,end}-{1..3}.mp3` | 9 | `src/data/zenSessions.json` (`emergency-cooling`) |
| **Zen — Incremental Peace** | `public/audio/zen/zen-inc-{open,mid,end}-{1..3}.mp3` | 9 | `src/data/zenSessions.json` (`incremental-peace`) |
| **Zen — Smart Working Reset** | `public/audio/zen/zen-sw-{open,mid,end}-{1..3}.mp3` | 9 | `src/data/zenSessions.json` (`smart-working-reset`) |
| **Musica Zen (Google Flow)** | `public/audio/music/ambient-01.mp3` … `ambient-08.mp3` | 8 | `src/data/musicTracks.json` |

---

## 2. Generazione batch con `scripts/generate_qwen_tts.py`

Il repository include lo script Python [`scripts/generate_qwen_tts.py`](../../scripts/generate_qwen_tts.py) per generare automaticamente tutte le **90 clip vocali** (`45` VU + `45` Zen) dai file JSON ufficiali.

```bash
# 1. Installa i pacchetti Python (una volta sola)
pip install -U qwen-tts soundfile torch

# 2. Verifica in dry-run le 90 clip pianificate
python3 scripts/generate_qwen_tts.py --dry-run

# 3. Genera tutte le 90 clip in public/audio/vu/ e public/audio/zen/
#    (usa ffmpeg per MP3 mono 24kHz 128kbps; se ffmpeg manca salva .wav)
python3 scripts/generate_qwen_tts.py --skip-existing --loudnorm

# 4. Esempio: genera solo le frasi VU o solo le micro-frasi Zen
python3 scripts/generate_qwen_tts.py --only vu --skip-existing
python3 scripts/generate_qwen_tts.py --only zen --skip-existing
```

Opzioni principali dello script:
- `--backend qwen_tts|command`: modello locale Qwen3-TTS oppure comando CLI esterno (`--command-template`).
- `--model`: modello Qwen3-TTS (default `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice`).
- `--speaker`, `--instruct`, `--language`: personalizzano voce e prosodia italiana.
- `--only vu|zen|all`, `--skip-existing`, `--dry-run`, `--loudnorm`.

---

## 3. Musica Ambient Google Flow (`public/audio/music/`)

1. Genera fino a **8 tracce ambient** strumentali calme (es. pad caldi, texture lo-fi/ambient senza percussioni invasive) con **Google Flow Music**.
2. Esporta in `.mp3` (`128–192 kbps`) e salvale come:
   - `public/audio/music/ambient-01.mp3` … `public/audio/music/ambient-08.mp3`
   *(puoi anche caricarne solo 2 o 3 all’inizio: il motore salta automaticamente i file non ancora presenti).*
3. Il player (`src/utils/musicPlayer.ts`):
   - pesca in ordine casuale anti-repeat tra le tracce disponibili;
   - applica fade-in dolce fino a volume `0.34`;
   - applica **ducking automatico** (`0.34` → `0.09`) ogni volta che `audioPlayer.ts` riproduce una voce guida (MP3 o TTS) e risale morbido al termine;
   - passa automaticamente a una nuova traccia random quando la corrente termina.

---

## 4. Caching Offline PWA (Workbox `CacheFirst`)

In `vite.config.ts`, Workbox intercetta `/\/audio\/.*\.(mp3|wav|ogg|m4a)$/i` con strategia **`CacheFirst`** (`andreacalm-audio-v1`, `maxEntries: 150`, scadenza `60 giorni`).
Ogni file ascoltato viene salvato su richiesta nella cache offline del dispositivo mantenendo leggero il primo avvio della PWA.
