import { useCallback, useEffect, useRef, useState } from 'react';
import { stopGameMusic } from '../utils/gameMusic';
import {
  HOME_LRC_STORAGE_KEY,
  HOME_MP3_URL,
  loadLyricsLines,
  serializeLrc,
  type LrcLine,
} from './lrc';

/** Hidden timing editor (?view=home&karaoke=edit): tap (or space) at the start of each line. */
export function KaraokeEditor() {
  const [lyrics, setLyrics] = useState<string[] | null>(null);
  const [phase, setPhase] = useState<'idle' | 'run' | 'done'>('idle');
  const [idx, setIdx] = useState(0);
  const [lrc, setLrc] = useState('');
  const [msg, setMsg] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stamps = useRef<number[]>([]);

  useEffect(() => {
    stopGameMusic();
    void loadLyricsLines().then(setLyrics);
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const start = () => {
    audioRef.current?.pause();
    const a = new Audio(HOME_MP3_URL());
    a.currentTime = 0;
    audioRef.current = a;
    stamps.current = [];
    setIdx(0);
    setMsg('');
    setPhase('run');
    void a.play().catch(() => setMsg('Audio non avviabile: riprova.'));
  };

  const finish = useCallback((lines: string[]) => {
    audioRef.current?.pause();
    const out: LrcLine[] = lines.map((text, i) => ({ t: stamps.current[i] ?? 0, text }));
    const text = serializeLrc(out);
    setLrc(text);
    try {
      localStorage.setItem(HOME_LRC_STORAGE_KEY, text);
    } catch {
      setMsg('Impossibile salvare sul dispositivo.');
    }
    setPhase('done');
  }, []);

  const tap = useCallback(() => {
    if (phase !== 'run' || !lyrics || !audioRef.current) return;
    stamps.current[idx] = audioRef.current.currentTime;
    if (idx + 1 >= lyrics.length) finish(lyrics);
    else setIdx(idx + 1);
  }, [phase, lyrics, idx, finish]);

  const undo = () => {
    if (idx === 0) return;
    stamps.current.length = idx - 1;
    setIdx(idx - 1);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' && phase === 'run') {
        e.preventDefault();
        tap();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, tap]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lrc);
      setMsg('Copiato.');
    } catch {
      const ta = document.getElementById('karaoke-lrc') as HTMLTextAreaElement | null;
      ta?.select();
      setMsg(document.execCommand?.('copy') ? 'Copiato.' : 'Seleziona il testo e copia a mano.');
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([lrc], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'home.lrc';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const exit = () => {
    audioRef.current?.pause();
    window.location.href = `${window.location.pathname}?view=home`;
  };

  return (
    <div className="kedit">
      <h1 className="kedit-title">Karaoke · timing</h1>
      {lyrics === null && <p className="kedit-hint">Carico i testi…</p>}
      {lyrics && lyrics.length === 0 && <p className="kedit-hint">home.lyrics.txt non trovato.</p>}
      {lyrics && lyrics.length > 0 && phase === 'idle' && (
        <>
          <p className="kedit-hint">
            La canzone parte da 0. Tocca lo schermo (o premi spazio) all&apos;inizio di ogni riga. {lyrics.length} righe.
          </p>
          <button type="button" className="kedit-btn" onClick={start}>▶ Avvia</button>
        </>
      )}
      {lyrics && phase === 'run' && (
        <div className="kedit-stage" onPointerDown={tap} role="button" tabIndex={0}>
          <div className="kedit-count">{idx + 1} / {lyrics.length}</div>
          <div className="kedit-line">{lyrics[idx]}</div>
          <div className="kedit-next">{lyrics[idx + 1] ?? ''}</div>
          <div className="kedit-tap">TOCCA all&apos;inizio della riga grande</div>
        </div>
      )}
      {phase === 'run' && (
        <div className="kedit-row">
          <button type="button" className="kedit-btn kedit-btn-alt" onClick={undo}>↩ Indietro</button>
          <button type="button" className="kedit-btn kedit-btn-alt" onClick={start}>Ricomincia</button>
        </div>
      )}
      {phase === 'done' && (
        <>
          <p className="kedit-hint">
            Fatto: salvato su questo dispositivo e già in uso. Per tutti, copia il testo in public/audio/music/home.lrc.
          </p>
          <textarea id="karaoke-lrc" className="kedit-text" readOnly value={lrc} />
          <div className="kedit-row">
            <button type="button" className="kedit-btn" onClick={() => void copy()}>Copia</button>
            <button type="button" className="kedit-btn" onClick={download}>Scarica</button>
            <button type="button" className="kedit-btn kedit-btn-alt" onClick={start}>Rifai</button>
          </div>
        </>
      )}
      {msg && <p className="kedit-hint">{msg}</p>}
      <button type="button" className="kedit-btn kedit-btn-alt" onClick={exit}>Esci</button>
    </div>
  );
}
