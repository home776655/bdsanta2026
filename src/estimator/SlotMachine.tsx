import { useCallback, useEffect, useRef, useState } from 'react';
import { pickFillers, pickPhrase, SLOT_FILLERS, SLOT_PHRASES, type Phrase } from './phrases';
import { vibrate, type EstimatorSfx } from './hooks';

const BULBS = 14;

export function SlotMachine({ sfx }: { sfx: EstimatorSfx }) {
  const strip = useRef<HTMLDivElement>(null);
  const recent = useRef<string[]>([]);
  const timers = useRef<number[]>([]);
  const busy = useRef(false);
  const anim = useRef<Animation | null>(null);
  const [items, setItems] = useState<Phrase[]>([SLOT_FILLERS[0], SLOT_PHRASES[0], SLOT_FILLERS[1]]);
  const [center, setCenter] = useState(1);
  const [state, setState] = useState<'idle' | 'spinning' | 'win'>('idle');

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const spin = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    setState('spinning');
    sfx.shake();
    vibrate([25, 30, 25]);
    const r = pickPhrase(SLOT_PHRASES, recent.current, Math.random, 4);
    recent.current = r.recent;
    const current = items[center];
    const fillers = pickFillers(SLOT_FILLERS, 16);
    const mix: Phrase[] = [];
    fillers.forEach((f, i) => {
      mix.push(f);
      if (i % 4 === 2) mix.push(SLOT_PHRASES[(i * 3) % SLOT_PHRASES.length]);
    });
    const next: Phrase[] = [items[center - 1] ?? SLOT_FILLERS[2], current, ...mix, r.phrase, SLOT_FILLERS[(Math.random() * SLOT_FILLERS.length) | 0]];
    const targetIdx = next.length - 2;
    setItems(next);
    setCenter(targetIdx);
    // let React render the new strip, then animate
    requestAnimationFrame(() => {
      const el = strip.current;
      if (!el) return;
      const ROW = (el.firstElementChild as HTMLElement | null)?.offsetHeight || 46;
      const from = 0; // current phrase sits at index 1 (center)
      const to = -(targetIdx - 1) * ROW;
      const dur = 3400;
      const a = el.animate(
        [
          { transform: `translateY(${from}px)`, filter: 'blur(0px)', offset: 0, easing: 'cubic-bezier(.5,0,.8,.6)' },
          { transform: `translateY(${to * 0.22}px)`, filter: 'blur(5px)', offset: 0.2, easing: 'linear' },
          { transform: `translateY(${to * 0.78}px)`, filter: 'blur(5px)', offset: 0.62, easing: 'cubic-bezier(.2,.7,.3,1)' },
          { transform: `translateY(${to - 12}px)`, filter: 'blur(0.5px)', offset: 0.88, easing: 'ease-in-out' },
          { transform: `translateY(${to}px)`, filter: 'blur(0px)', offset: 1 },
        ],
        { duration: dur, fill: 'forwards' },
      );
      anim.current = a;
      for (let i = 0; i < 22; i++) {
        const t = Math.pow(i / 21, 1.9) * dur * 0.9;
        timers.current.push(window.setTimeout(() => sfx.tick(), t));
      }
      timers.current.push(
        window.setTimeout(() => {
          sfx.thud();
          vibrate(35);
        }, dur - 60),
        window.setTimeout(() => {
          setState('win');
          anim.current?.cancel();
          anim.current = null;
          busy.current = false;
          sfx.win();
          vibrate([70, 50, 70, 50, 160]);
        }, dur + 80),
      );
    });
  }, [items, center, sfx]);

  return (
    <div className="est-stage sl-stage">
      <div className={`sl-machine ${state}`}>
        <div className="sl-marquee">
          <div className="sl-bulbs">
            {Array.from({ length: BULBS }, (_, i) => (
              <i key={i} style={{ animationDelay: `${(i % 2) * 0.35}s` }} />
            ))}
          </div>
          <div className="sl-title">BdSound Slots</div>
        </div>
        <div className="sl-body">
          <div className="sl-cabinet">
            <div className="sl-window">
              <div className="sl-strip" ref={strip} style={{ transform: `translateY(calc(var(--row) * ${state === 'spinning' ? 0 : -(center - 1)}))` }}>
                {items.map((p, i) => (
                  <div className={`sl-row ${i === center ? 'is-center' : ''}`} key={`${i}-${p.id}`}>
                    {p.text}
                  </div>
                ))}
              </div>
              <div className="sl-shade" />
              <div className="sl-payline" />
              <span className="sl-arrow l" />
              <span className="sl-arrow r" />
            </div>
            <div className={`sl-lamps ${state}`}>
              <span>STIMA</span>
              <span>OK</span>
              <span>JACKPOT</span>
            </div>
          </div>
          <button
            type="button"
            className={`sl-lever ${state === 'spinning' ? 'pulled' : ''}`}
            onClick={spin}
            aria-label="Tira la leva"
            disabled={state === 'spinning'}
          >
            <span className="sl-lever-rod" />
            <span className="sl-lever-ball" />
            <span className="sl-lever-base" />
          </button>
        </div>
      </div>
      <div className={`est-result ${state === 'win' ? 'show' : ''}`} aria-live="polite">
        {state === 'win' ? (
          <>
            <div className="est-result-big">{items[center].text}</div>
            <div className="est-result-sub">Stima confermata: sempre quella</div>
          </>
        ) : (
          <div className="est-result-sub">{state === 'spinning' ? 'I rulli girano…' : 'Tira la leva o premi GIRA'}</div>
        )}
      </div>
      <button type="button" className="est-cta" onClick={spin} disabled={state === 'spinning'}>
        {state === 'spinning' ? 'Rulli in corsa…' : 'GIRA'}
      </button>
    </div>
  );
}
