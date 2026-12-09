import { useCallback, useEffect, useRef, useState } from 'react';
import { BALL_PHRASES, pickPhrase } from './phrases';
import { useShake, vibrate, type EstimatorSfx } from './hooks';
import { MotionHint } from './MotionHint';

export function EightBall({ sfx }: { sfx: EstimatorSfx }) {
  const ball = useRef<HTMLDivElement>(null);
  const recent = useRef<string[]>([]);
  const timers = useRef<number[]>([]);
  const busy = useRef(false);
  const [phase, setPhase] = useState<'idle' | 'shaking' | 'shown'>('idle');
  const [text, setText] = useState<string>('');

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const shake = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    setPhase('shaking');
    sfx.shake();
    vibrate([40, 30, 40, 30, 40, 30, 60]);
    ball.current?.animate(
      [
        { transform: 'translate(0,0) rotate(0deg)' },
        { transform: 'translate(-14px,6px) rotate(-9deg)', offset: 0.1 },
        { transform: 'translate(14px,-8px) rotate(8deg)', offset: 0.22 },
        { transform: 'translate(-12px,8px) rotate(-7deg)', offset: 0.34 },
        { transform: 'translate(12px,-6px) rotate(6deg)', offset: 0.46 },
        { transform: 'translate(-8px,4px) rotate(-4deg)', offset: 0.58 },
        { transform: 'translate(6px,-3px) rotate(3deg)', offset: 0.7 },
        { transform: 'translate(-3px,2px) rotate(-1.5deg)', offset: 0.84 },
        { transform: 'translate(0,0) rotate(0deg)' },
      ],
      { duration: 1400, easing: 'ease-in-out' },
    );
    for (let i = 0; i < 4; i++) timers.current.push(window.setTimeout(() => sfx.tick(), 200 + i * 280));
    timers.current.push(
      window.setTimeout(() => {
        const r = pickPhrase(BALL_PHRASES, recent.current);
        recent.current = r.recent;
        setText(r.phrase.text);
        setPhase('shown');
        busy.current = false;
        sfx.win();
        vibrate([50, 40, 100]);
      }, 1450),
    );
  }, [sfx]);

  const motion = useShake(shake, true);

  return (
    <div className="est-stage eb-stage">
      <div className="est-sub">La sfera dell&rsquo;Ingegneria</div>
      <button type="button" className="eb-hit" onClick={shake} aria-label="Scuoti la sfera">
        <div className="eb-floor" />
        <div className="eb-ball" ref={ball}>
          <div className="eb-gloss" />
          <div className="eb-brand">BD</div>
          <div className="eb-window">
            <div className={`eb-tri ${phase}`}>
              {phase === 'shown' ? <span>{text}</span> : <b>{phase === 'shaking' ? '…' : '?'}</b>}
            </div>
          </div>
        </div>
      </button>
      <div className={`est-result ${phase === 'shown' ? 'show' : ''}`} aria-live="polite">
        {phase === 'shown' ? (
          <div className="est-result-big eb-text">{text}</div>
        ) : (
          <div className="est-result-sub">{phase === 'shaking' ? 'La sfera sta calcolando…' : 'Fai una domanda, poi scuoti'}</div>
        )}
      </div>
      <MotionHint state={motion.state} onRequest={motion.request} label="Scuoti il telefono" />
      <button type="button" className="est-cta" onClick={shake} disabled={phase === 'shaking'}>
        {phase === 'shaking' ? 'Divinazione…' : 'Scuoti la sfera'}
      </button>
    </div>
  );
}
