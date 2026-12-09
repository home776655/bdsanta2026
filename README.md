# ANDREA DSP™ — Digital Serenity Processor (BdSanta 2026)

> **Handoff & Reference Guide** — Documentazione completa di prodotto, architettura, asset, pipeline TTS e CI/CD per sviluppatori e agenti AI (es. Codex).

**Live URL (GitHub Pages):** https://home776655.github.io/bdsanta2026/  
**Repository:** `https://github.com/home776655/bdsanta2026.git` (branch `main`, deploy automatico via GitHub Actions)

---

## 1. Contesto di Prodotto & Vincoli Fondamentali

**ANDREA DSP™ — Digital Serenity Processor** è la componente digitale PWA mobile-first del regalo aziendale **BdSanta 2026** (nota: scrivere sempre `BdSanta`, mai `BDSanta`) per **Andrea**, Director of Engineering di **BDsound** (azienda audio/DSP).

- **Tono editoriale**: ironia affettuosa, tecnica e da colleghi (audio/DSP, embedded/FPGA, software/AI, fantascienza rigorosa alla *Interstellar*). Mai offensivo o punitivo.
- **Zero server, zero backend, zero API key, zero costi ricorrenti**: tutto gira 100% client-side nel browser.
- **Privacy 100% locale**: il microfono del VU Meter viene analizzato esclusivamente in memoria tramite Web Audio API (`dBFS` relativi + calibrazione noise floor). **Non** si afferma mai una misurazione calibrata in dB SPL né un rilevamento scientifico della rabbia.
- **Offline-first PWA**: `vite-plugin-pwa` + Workbox (`CacheFirst` su `public/audio/**`, precache di JS/CSS/HTML/SVG/JPG/JSON).
- **Deep-link QR preservati**: tutti gli URL `?view=...` (incluso l'alias legacy `?view=agc`) devono rimanere retrocompatibili per i QR code stampati sulla scatola e sulle carte fisiche.

---

## 2. Identità Visiva Ufficiale (`ANDREA DSP™`)

Hardware-inspired luxury cockpit coerente con packaging e carte fisiche:

| Token | Valore | Ruolo |
| --- | --- | --- |
| **Background** | `#0B1220` | Midnight Navy profondo |
| **Surface** | `#172434` | Pannelli e plance in alluminio anodizzato |
| **Secondary** | `#2C3E50` | Titanio spazzolato e smussi strutturali |
| **Gold** | `#D4AF37` | Cornici oro champagne, viti, accenti `LEGENDARY` |
| **Cyan** | `#00E6FF` | Signal Processing, mirini, tracciati ottici |
| **Emerald** | `#10B981` | Recovery Protocol, Zen, stato locked |
| **Violet** | `#A78BFA` | System Control, Brain Reset |
| **Text** | `#E2E8F0` | Tipografia ad alta leggibilità |

Monogramma `A` integrato con forma d'onda: `src/components/BrandLogo.tsx`, `public/icons/icon-192.svg`, `public/icons/icon-512.svg`.

---

## 3. Stack Tecnologico & Stato Corrente (v7 Completa)

- **Frontend**: React `18.3.1`, TypeScript `5.7.2` (strict), Vite `6.0.5`, `lucide-react` `0.468.0`
- **3D Engine**: Three.js `0.171.0` (`@types/three` `0.171.0`) — isolato in chunk lazy-loaded dedicato (`manualChunks: { three: ['three'] }`)
- **PWA**: `vite-plugin-pwa` `0.21.1`
- **Test**: Vitest `3.0.5` (`environment: 'node'`)
- **Deploy**: GitHub Actions (`.github/workflows/deploy.yml`, Node 22) → GitHub Pages

### Milestone v7 Completate (tutte verificate green su `main`)
| Milestone | Commit | Contenuto principale |
| --- | --- | --- |
| **M1 — Pro VU Meter** | `2b1b191` | Strumento analogico caldo con fisica a molla smorzata del 2° ordine, barra LED 30 segmenti con peak hold, storico vocale 15 s, striscia 5 livelli escalation, 4 `RotaryKnob` DSP, Fullscreen Call Mode. |
| **M2 — Zen 5 Esperienze** | `639dc71` | 5 scene Canvas organiche su clock master condiviso (*Morning Boot*, *Pre-Meeting Buffer*, *Emergency Cooling*, *Incremental Peace*, *Smart Working Reset*), UI attiva minimale, toggle pause respiratorie opzionali (`localStorage`). |
| **M3 — Arcade Core** | `639dc71` | `ArcadeStage` (fullscreen/landscape con controlli touch sovrapposti, scroll-lock, pausa/restart, auto-pausa su `visibilitychange`), `useGamepad` (Gamepad API), `adaptiveQuality` (60fps adattivo). |
| **M4 — Gargantua 3D** | `df5a2b4` | Simulazione pura separata (`gargantuaSim.ts`) + renderer 3D Three.js + shader GLSL (`GargantuaRenderer3D.ts`) per 4 missioni × 3 livelli + sequenze cinematografiche di vittoria, lazy-loaded via `React.lazy`. |
| **M5 — 10 Giochi 2.5D** | `5d015a3` | Identità grafica 2.5D dedicata e controlli diretti (manopole, drag su canvas, swipe, tastiera, gamepad) per tutti i 10 minigiochi. |
| **M6 — Audio TTS VoxCPM2** | `173071c` | Tutte le **90/90** clip vocali italiane (45 VU + 45 Zen) rigenerate con **VoxCPM2 8-bit**, zero-shot voice cloning, dizionario fonetico italiano e broadcast mastering (`-16/-19 dBFS`, limiter `-1 dBFS`, AAC 64 kbps `.m4a`). |

---

## 4. Architettura & Mappa del Repository

```text
.
├── .github/workflows/deploy.yml   # CI: npm ci -> npm run test -> npm run build -> Pages deploy
├── package.json                   # Script: dev, build, preview, test, typecheck
├── vite.config.ts                 # Base path dinamico, VitePWA/Workbox, manualChunks(three)
├── public/
│   ├── 404.html                   # SPA fallback per GitHub Pages
│   ├── icons/                     # icon-192.svg, icon-512.svg (monogramma ANDREA DSP™)
│   ├── assets/
│   │   ├── home/                  # hero_dsp_bg.jpg, card_vu_meter.jpg, card_zen.jpg, card_reset.jpg
│   │   ├── zen/                   # 5 copertine 16:9 per le modalità Zen
│   │   ├── games/                 # 11 copertine 16:9 per i giochi Brain Reset
│   │   └── gargantua/             # gargantua_bg.jpg, miller_ocean.jpg, mann_ice.jpg
│   └── audio/
│       ├── vu/                    # 45 clip .m4a (vu-warn-01..15, vu-clip-01..15, vu-red-01..15)
│       ├── zen/                   # 45 clip .m4a (5 sessioni × 3 slot open/mid/end × 3 varianti)
│       ├── music/                 # (Opzionale) Tracce ambient .mp3/.m4a dichiarate in musicTracks.json
│       └── preview/               # Gitignored: clip locali di test comparativo TTS
├── scripts/
│   ├── generate_voxcpm_tts.py     # Pipeline TTS attiva (VoxCPM2 8-bit + mastering + afconvert)
│   ├── tts_pronunciation_manifest.json # 90 voci con text, tts_text fonetico e metadati
│   ├── voice_refs/                # ref_vu.wav (voce maschile radio) e ref_zen.wav (voce femminile calda)
│   ├── generate_qwen_tts.py       # Script legacy Qwen3-TTS (mantenuto per riferimento)
│   └── generate_qwen_tts_pixi.py  # Script legacy Qwen3-TTS via PIXI
└── src/
    ├── App.tsx                    # Router query-param, stato viste (home|vu|zen|reset), NavShell
    ├── main.tsx                   # Entry point React
    ├── styles/theme.css           # Design system ANDREA DSP™ (tokens, glass/metal, responsive)
    ├── types/index.ts             # Tipi condivisi (ViewId, AppRoute, VuPhrase, ZenSession, ecc.)
    ├── data/
    │   ├── vuPhrases.json         # 45 frasi VU Meter (warn/clip/red)
    │   ├── zenSessions.json       # 5 sessioni Zen (ritmi respiratori, 3×3 varianti vocali)
    │   └── musicTracks.json       # Catalogo 8 tracce ambient opzionali per Zen
    ├── dsp/
    │   ├── agcEngine.ts           # Motore DSP puro: RMS, Peak, Attack/Release, isteresi, cooldown, 5 livelli
    │   └── agcEngine.test.ts      # Unit test Vitest del motore AGC
    ├── hooks/
    │   ├── useMicrophoneAgc.ts    # Web Audio API getUserMedia + AnalyserNode + simulazione test
    │   ├── useAudioCue.ts         # Riproduzione cue vocali + fallback SpeechSynthesis
    │   └── useGamepad.ts          # Polling Gamepad API per arcade/Gargantua
    ├── utils/
    │   ├── deepLink.ts            # parseRoute / buildRouteUrl / syncRouteToHistory
    │   ├── audioPlayer.ts         # Player M4A/MP3/WAV con controllo Content-Type + fallback TTS browser
    │   ├── musicPlayer.ts         # Musica ambient random con fade-in e ducking vocale
    │   ├── audioSettings.ts       # Mute globale e preferenze audio in localStorage
    │   ├── antiRepeat.ts          # Selezione casuale senza ripetizioni ravvicinate
    │   ├── chiptune.ts            # Synth Web Audio SFX & BGM per i giochi
    │   ├── adaptiveQuality.ts     # Monitor FPS e tier qualità (high/medium/low) per mobile
    │   ├── storage.ts             # Wrapper sicuro localStorage
    │   └── logger.ts              # Logging strutturato
    ├── components/
    │   ├── NavShell.tsx           # Header compatto con logo, 4 tab (Home/VU/Zen/Reset) e toggle Audio
    │   ├── BrandLogo.tsx          # Monogramma A + waveform
    │   ├── VuMeterCanvas.tsx      # VU analogico caldo (spring physics) + LED peak-hold + sparkline 15s
    │   ├── RotaryKnob.tsx         # Manopola rotativa 3D riutilizzabile (drag, wheel, double-tap, tastiera)
    │   ├── BreathingOrb.tsx       # 5 scene organiche Zen sincronizzate su master clock
    │   ├── ArcadeStage.tsx        # Contenitore fullscreen/landscape arcade + controlli touch + pausa auto
    │   ├── VirtualJoypad.tsx      # Joypad touch per giochi mobile
    │   ├── AudioBar.tsx           # Controlli riproduzione frase/cue
    │   └── LevelBadge.tsx         # Badge livelli 1–5
    ├── views/
    │   ├── HomeView.tsx           # Home cinematografica con Hero 3D, 3 pannelli principali + banner Gargantua
    │   ├── VuMeterView.tsx        # Vista VU Meter + 5 livelli + 4 RotaryKnob DSP + Fullscreen Call Mode
    │   ├── ZenView.tsx            # Selezione 5 modalità + player immersivo minimale + toggle apnea opzionale
    │   └── BrainResetView.tsx     # Hub 11 giochi + lazy loading di GargantuaLabGame
    └── games/
        ├── GargantuaLabGame.tsx   # Wrapper UI/HUD per Gargantua 3D (lazy-loaded)
        ├── gargantua/
        │   ├── gargantuaSim.ts    # Simulazione e fisica pura (4 missioni × 3 livelli + cinematics)
        │   └── GargantuaRenderer3D.ts # Renderer Three.js + GLSL shaders (oceano, onda, buco nero, cockpit)
        ├── dsp/                   # PhaseLockGame, NotchHunterGame, AsrcSurferGame, BeamformerDefenderGame
        ├── hw/                    # HexCalmGame, PcbDashGame, MemoryStackGame, OscilloscopeFlappyGame
        └── code/                  # BugInvadersGame, PromptArkanoidGame
```

---

## 5. Navigazione & Deep-Link QR (`src/utils/deepLink.ts`)

La navigazione usa 4 viste nell'header compatto (`Home`, `VU Meter`, `Zen`, `Reset`) sincronizzate via query string (`history.replaceState`):

| Target / Contesto | Query String QR | Note |
| --- | --- | --- |
| **Home** | `?view=home` *(o nessun param)* | Dashboard cinematografica con accesso rapido a VU, Zen, Reset e Gargantua. |
| **VU Meter** | `?view=vu` | Apre il *Vocal Unstability Meter* live. |
| **Alias legacy AGC** | `?view=agc` | Mappato automaticamente su `vu`. |
| **Zen — Selezione** | `?view=zen` | Scelta delle 5 modalità respiratorie. |
| **Zen — Morning Boot** | `?view=zen&session=morning-boot` | 2 min · Nucleo energetico solare |
| **Zen — Pre-Meeting Buffer** | `?view=zen&session=pre-meeting-buffer` | 2 min · Onde acustiche stabilizzate |
| **Zen — Emergency Cooling** | `?view=zen&session=emergency-cooling` | 90 s · Raffreddamento processore 3D |
| **Zen — Incremental Peace** | `?view=zen&session=incremental-peace` | 3 min · Loto organico 3D su acqua |
| **Zen — Smart Working Reset** | `?view=zen&session=smart-working-reset` | 4 min · Sfera energetica spaziale |
| **Brain Reset — Hub** | `?view=reset` | 11 giochi (1 Flagship Legendary + 10 tecnici). |
| **Brain Reset — Gargantua 3D** | `?view=reset&game=gargantua` | 4 missioni Three.js (*Docking*, *Miller Escape*, *Mann Turret*, *Black Hole Slingshot*). |
| **Brain Reset — Altri 10 Giochi** | `?view=reset&game=<id>` | `phase-lock`, `notch-hunter`, `asrc-surfer`, `beamformer-defender`, `hex-calm`, `pcb-dash`, `memory-stack`, `osc-flappy`, `bug-invaders`, `prompt-arkanoid`. |
| **Plugin 01 — Smorza Usei Compressor™** | `?view=smorza` *(alias `compressor`, `smorza-usei`)* | Compressore analogico VST satirico sull'entusiasmo + 6 preset + CEO Bypass. |
| **Plugin 02 — BDsound Time Estimator™** | `?view=estimator` *(alias `time-estimator`, `bdsound-estimator`)* | Motore di stima deterministico (5 MINUTI / 2 SETTIMANE, Confidence 100%) + Andrea Validation Engine™ + Reality Check. |

---

## 6. Pipeline Audio, Voci TTS & Musica Ambient

### A. Voci Preregistrate (`public/audio/vu/*.m4a`, `public/audio/zen/*.m4a`)
- **Motore attivo**: **VoxCPM2 8-bit** (`mlx_audio` su macOS Apple Silicon / Metal), eseguito tramite `/Users/Shared/PIXI/.venv/bin/python`.
- **Script**: `scripts/generate_voxcpm_tts.py`
- **Manifest fonetico**: `scripts/tts_pronunciation_manifest.json` separa il testo visualizzato in UI (`text`) dal testo normalizzato foneticamente per la pronuncia italiana naturale di termini tecnici inglesi e sigle (`tts_text`).
- **Voice cloning zero-shot**:
  - VU Meter (45 clip): voce maschile radio/ironica clonata da `scripts/voice_refs/ref_vu.wav` → mastering `-16 dBFS` RMS.
  - Zen (45 clip): voce femminile dolce/vellutata clonata da `scripts/voice_refs/ref_zen.wav` → mastering `-19 dBFS` RMS.
- **Post-processing**: trim dei silenzi iniziali/finali, soft peak limiter `-1 dBFS`, encoding AAC 64 kbps mono `.m4a` tramite `/usr/bin/afconvert -f m4af -d aac -b 64000`.
- **Rigenerazione locale** (es. dopo modifiche al manifest):
  ```bash
  # Singola categoria o tutte le 90 clip
  /Users/Shared/PIXI/.venv/bin/python scripts/generate_voxcpm_tts.py --only all
  /Users/Shared/PIXI/.venv/bin/python scripts/generate_voxcpm_tts.py --only vu
  /Users/Shared/PIXI/.venv/bin/python scripts/generate_voxcpm_tts.py --only zen
  ```
- **Fallback runtime**: `src/utils/audioPlayer.ts` verifica il `Content-Type` (`audio/*`, `video/mp4`, `octet-stream`; rifiuta `text/html` per evitare falsi 200 da SPA fallback) e ripiega automaticamente su `window.speechSynthesis` se un file manca.

### B. Musica Ambient Zen (`public/audio/music/`)
- Ogni sessione Zen ha una propria traccia MP3 dedicata in loop con fade-in e ducking vocale (`src/data/musicTracks.json`):
  - `public/audio/music/morning-boot.mp3`
  - `public/audio/music/pre-meeting-buffer.mp3`
  - `public/audio/music/emergency-cooling.mp3`
  - `public/audio/music/incremental-peace.mp3`
  - `public/audio/music/smart-working-reset.mp3`
- `src/utils/musicPlayer.ts` gestisce in modo sicuro l'eventuale assenza dei file (resta silenzioso senza errori) e riproduce automaticamente la traccia della sessione appena presente.

---

## 7. Sviluppo Locale, Test, Build & CI/CD

### Comandi npm (richiede Node.js 20+)
```bash
npm install        # Installa dipendenze
npm run dev        # Dev server Vite locale
npm run test       # Test unitari Vitest (src/dsp/agcEngine.test.ts)
npm run typecheck  # Strict TypeScript check (tsc --noEmit)
npm run build      # tsc --noEmit && vite build -> dist/
npm run preview    # Anteprima locale del bundle dist/
```

### Nota sull'ambiente macOS locale usato finora
- Su questa macchina macOS **non sono installati localmente** `node`, `npm`, `gh`, `brew` né `ffmpeg`.
- La verifica completa (`npm run test`, `tsc --noEmit`, `vite build`, bundle PWA) e il deploy su GitHub Pages avvengono automaticamente su ogni `push` su `main` tramite `.github/workflows/deploy.yml` (Node 22).
- Per generare audio con `mlx` su macOS Metal è necessario l'accesso GPU fuori da eventuali sandbox ristrette.

---

## 8. Note Operative per il Prossimo Agente AI (es. Codex)

1. **Non rompere i vincoli di prodotto**: niente backend, niente API key, niente tracking, privacy locale sul microfono, toni ironici ma affettuosi, branding `ANDREA DSP™` e `BdSanta` (non `BDSanta`).
2. **Preserva sempre i deep link QR** in `src/utils/deepLink.ts` (`?view=home|vu|agc|zen|reset`, `&session=`, `&game=`).
3. **Mantieni la separazione Three.js**: `GargantuaLabGame.tsx` è lazy-loaded da `BrainResetView.tsx` e `three` è in `manualChunks` su `vite.config.ts` per non appesantire il first-load di Home/VU/Zen su mobile.
4. **Se modifichi frasi VU o Zen**: aggiorna sia `src/data/vuPhrases.json` / `src/data/zenSessions.json` sia `scripts/tts_pronunciation_manifest.json`, poi rigenera solo le clip cambiate con `scripts/generate_voxcpm_tts.py`.
5. **Possibili miglioramenti futuri opzionali** (non bloccanti):
   - Caricare i 5 file MP3 dedicati in `public/audio/music/<session-id>.mp3` (già cablati in `musicTracks.json` e `musicPlayer.ts`).
   - Aggiungere test unitari dedicati per `src/games/gargantua/gargantuaSim.ts` e `src/utils/deepLink.ts`.
   - Eventuali ritocchi di bilanciamento/playtest su smartphone reali dopo prova dal vivo.
