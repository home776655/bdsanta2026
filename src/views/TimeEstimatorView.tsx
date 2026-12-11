import { useEffect, useLayoutEffect, useRef } from 'react';
import { startGameMusic, stopGameMusic } from '../utils/gameMusic';
import { useEstimatorSfx } from '../estimator/hooks';
import { SlotMachine } from '../estimator/SlotMachine';
import '../estimator/estimator.css';

export function TimeEstimatorView() {
  // Background MP3 (public/audio/games/estimator.mp3): loop; silent when the file is missing.
  useEffect(() => {
    startGameMusic('estimator');
    return () => stopGameMusic();
  }, []);

  const sfx = useEstimatorSfx();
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
      <SlotMachine sfx={sfx} />
    </div>
  );
}
