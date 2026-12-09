import { useLayoutEffect, useRef, useState } from 'react';
import { CircleDot, Cherry, Dices } from 'lucide-react';
import { useEstimatorSfx } from '../estimator/hooks';
import { DiceStage } from '../estimator/DiceStage';
import { SlotMachine } from '../estimator/SlotMachine';
import { EightBall } from '../estimator/EightBall';
import '../estimator/estimator.css';

type Mode = 'dice' | 'slot' | 'ball';

const MODES: Array<{ id: Mode; label: string; Icon: typeof Dices }> = [
  { id: 'dice', label: 'Dado', Icon: Dices },
  { id: 'slot', label: 'Slot', Icon: Cherry },
  { id: 'ball', label: 'Sfera', Icon: CircleDot },
];

export function TimeEstimatorView() {
  const sfx = useEstimatorSfx();
  const [mode, setMode] = useState<Mode>('dice');
  const root = useRef<HTMLDivElement>(null);
  // Fit the remaining viewport height: no page scroll on small phones.
  useLayoutEffect(() => {
    const fit = () => {
      const el = root.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.height = `${Math.max(320, window.innerHeight - top - 18)}px`;
    };
    fit();
    window.addEventListener('resize', fit);
    const t = window.setTimeout(fit, 300);
    return () => {
      window.removeEventListener('resize', fit);
      window.clearTimeout(t);
    };
  }, []);

  return (
    <div className="est-root" ref={root}>
      <div className="est-bar">
        <div className="est-seg" role="tablist" aria-label="Modalità">
          {MODES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={mode === id}
              className={mode === id ? 'on' : ''}
              onClick={() => setMode(id)}
            >
              <Icon size={15} />
              {label}
            </button>
          ))}
        </div>
      </div>
      {mode === 'dice' && <DiceStage sfx={sfx} />}
      {mode === 'slot' && <SlotMachine sfx={sfx} />}
      {mode === 'ball' && <EightBall sfx={sfx} />}
    </div>
  );
}
