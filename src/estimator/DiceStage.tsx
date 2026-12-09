import { useCallback, useEffect, useRef, useState } from 'react';
import { DICE_PHRASES, pickPhrase } from './phrases';
import { useShake, vibrate, type EstimatorSfx } from './hooks';
import { MotionHint } from './MotionHint';

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};
// face -> cube transform (1 is the front face)
const FACES: Array<[number, string]> = [
  [1, 'rotateY(0deg)'],
  [6, 'rotateY(180deg)'],
  [3, 'rotateY(90deg)'],
  [4, 'rotateY(-90deg)'],
  [5, 'rotateX(90deg)'],
  [2, 'rotateX(-90deg)'],
];

function Die({ innerRef, outerRef }: { innerRef: React.RefObject<HTMLDivElement>; outerRef: React.RefObject<HTMLDivElement> }) {
  return (
    <div className="dc-toss" ref={outerRef}>
      <div className="dc-tilt">
        <div className="dc-cube" ref={innerRef}>
          {FACES.map(([n, t]) => (
            <div className="dc-face" key={n} style={{ transform: `${t} translateZ(calc(var(--s) / 2))` }}>
              {Array.from({ length: 9 }, (_, i) => (
                <span key={i} className={PIPS[n].includes(i) ? 'pip on' : 'pip'} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DiceStage({ sfx }: { sfx: EstimatorSfx }) {
  const cubeA = useRef<HTMLDivElement>(null);
  const cubeB = useRef<HTMLDivElement>(null);
  const tossA = useRef<HTMLDivElement>(null);
  const tossB = useRef<HTMLDivElement>(null);
  const shadow = useRef<HTMLDivElement>(null);
  const recent = useRef<string[]>([]);
  const timers = useRef<number[]>([]);
  const [rolling, setRolling] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const roll = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    setRolling(true);
    setLine(null);
    sfx.shake();
    vibrate([30, 40, 30, 40, 30]);
    const rnd = (n: number) => Math.floor(Math.random() * n);
    const spin = (el: HTMLElement | null, dur: number) => {
      el?.animate(
        [
          { transform: `rotateX(${900 + rnd(4) * 90}deg) rotateY(${1080 + rnd(4) * 90}deg) rotateZ(${rnd(3) * 180}deg)` },
          { transform: 'rotateX(0deg) rotateY(0deg) rotateZ(0deg)' },
        ],
        { duration: dur, easing: 'cubic-bezier(.12,.62,.18,1)' },
      );
    };
    const toss = (el: HTMLElement | null, dur: number, h: number) => {
      el?.animate(
        [
          { transform: 'translateY(0) translateX(0)', offset: 0, easing: 'cubic-bezier(.2,.7,.4,1)' },
          { transform: `translateY(${-h}px) translateX(${rnd(30) - 15}px)`, offset: 0.35, easing: 'cubic-bezier(.6,0,.9,.5)' },
          { transform: 'translateY(0) translateX(0)', offset: 0.7, easing: 'cubic-bezier(.2,.7,.4,1)' },
          { transform: 'translateY(-26px)', offset: 0.84, easing: 'cubic-bezier(.6,0,.9,.5)' },
          { transform: 'translateY(0)', offset: 1 },
        ],
        { duration: dur },
      );
    };
    spin(cubeA.current, 1600);
    spin(cubeB.current, 1800);
    toss(tossA.current, 1600, 120);
    toss(tossB.current, 1800, 140);
    shadow.current?.animate(
      [
        { transform: 'scale(1)', opacity: 0.55 },
        { transform: 'scale(.55)', opacity: 0.25, offset: 0.35 },
        { transform: 'scale(1)', opacity: 0.55, offset: 0.7 },
        { transform: 'scale(.8)', opacity: 0.4, offset: 0.84 },
        { transform: 'scale(1)', opacity: 0.55 },
      ],
      { duration: 1800 },
    );
    timers.current.push(
      window.setTimeout(() => {
        sfx.thud();
        vibrate(25);
      }, 1100),
      window.setTimeout(() => sfx.thud(), 1450),
      window.setTimeout(() => {
        const r = pickPhrase(DICE_PHRASES, recent.current);
        recent.current = r.recent;
        setLine(r.phrase.text);
        setRolling(false);
        busy.current = false;
        sfx.win();
        vibrate([60, 40, 120]);
      }, 1850),
    );
  }, [sfx]);

  const motion = useShake(roll, true);

  return (
    <div className="est-stage dc-stage">
      <div className="est-sub">Il dado dell&rsquo;Ingegneria</div>
      <button type="button" className="dc-table" onClick={roll} aria-label="Lancia i dadi">
        <div className="dc-scene">
          <Die innerRef={cubeA} outerRef={tossA} />
          <Die innerRef={cubeB} outerRef={tossB} />
        </div>
        <div className="dc-shadow" ref={shadow} />
      </button>
      <div className={`est-result ${line ? 'show' : ''}`} aria-live="polite">
        {line ? (
          <>
            <div className="est-result-big">1 + 1 = 2 settimane</div>
            <div className="est-result-sub">{line}</div>
          </>
        ) : (
          <div className="est-result-sub">{rolling ? 'Il dado rotola…' : 'Scuoti per conoscere la stima'}</div>
        )}
      </div>
      <MotionHint state={motion.state} onRequest={motion.request} label="Scuoti il telefono" />
      <button type="button" className="est-cta" onClick={roll} disabled={rolling}>
        {rolling ? 'In volo…' : 'Lancia i dadi'}
      </button>
    </div>
  );
}
