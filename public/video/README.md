# Trailer di intro

Metti qui il file **`trailer.mp4`** (nome esatto). Se manca, il pulsante "▶ Trailer" nella Home non compare.

Formato consigliato:
- MP4 H.264 + AAC, durata 15 s
- 1080x1920 (verticale) oppure 1920x1080 (orizzontale)
- ~4-8 Mbps, massimo 10 MB circa
- `-movflags +faststart` (necessario per partire subito su iPhone)

Esempio: `ffmpeg -i in.mov -c:v libx264 -b:v 6M -c:a aac -b:a 128k -movflags +faststart trailer.mp4`

Facoltativo: `trailer-poster.jpg` (immagine mostrata prima dell'avvio).

Il video non viene messo in cache dal service worker (serve per le richieste Range di iOS Safari). Non committare il video se pesante.
