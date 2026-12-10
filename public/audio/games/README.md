# Musica di sottofondo dei giochi

Ogni gioco riproduce in loop il file `<id-gioco>.mp3` di questa cartella. Se il file manca il gioco
resta come prima (musica chiptune sintetizzata); se c'è, la chiptune BGM viene disattivata
(gli effetti SFX restano). Non serve altra configurazione: basta copiare il file.

## Nomi dei file

| File | Gioco |
|---|---|
| `gargantua.mp3` | Gargantua |
| `phase-lock.mp3` | Phase Lock |
| `notch-hunter.mp3` | Notch Hunter |
| `asrc-surfer.mp3` | ASRC Surfer |
| `beamformer-defender.mp3` | Beamformer Defender |
| `hex-calm.mp3` | Hex Calm |
| `pcb-dash.mp3` | PCB Dash |
| `memory-stack.mp3` | Memory Stack |
| `osc-flappy.mp3` | Osc Flappy |
| `bug-invaders.mp3` | Bug Invaders |
| `prompt-arkanoid.mp3` | Prompt Arkanoid |
| `smorza-usei.mp3` | Smorza Usei (runner) |
| `holdem.mp3` | Engineering Hold'em (poker, opzionale) |

## Formato consigliato

- MP3, 128-192 kbps, 44.1 o 48 kHz
- Loudness circa -16 LUFS integrati, picchi <= -1 dBTP
- Durata 1-3 minuti, con punti di loop senza stacco (inizio e fine combaciano)
- Dimensione < 3 MB (i file vengono messi in cache dalla PWA)

## Comportamento

Parte al primo tocco/tasto nel gioco (START), fade-in 0.8 s e fade-out 0.5 s, si ferma in pausa e quando
la scheda va in background, rispetta il mute globale, si ferma uscendo dal gioco.
Volume base come la musica Zen.

## Musica della Home

Il file `home.mp3` va in `public/audio/music/` (non qui). Gira in loop sulla Home e **riprende dall'ultima
posizione** quando si torna alla Home (posizione salvata in memoria e in localStorage ogni 2 s e alla chiusura,
quindi anche dopo aver riaperto l'app). Stessi fade, mute globale e regole di autoplay dei giochi; se manca resta silenzio.
Non si sovrappone mai a Zen, giochi o frasi VU (una sola musica alla volta).
