import { useEffect } from 'react';
import { HoldemGame } from '../games/holdem/HoldemGame';
import { startGameMusic, stopGameMusic } from '../utils/gameMusic';

/** Engineering Hold'em: Texas Hold'em vs the four management robots. */
export function HoldemView() {
  useEffect(() => {
    startGameMusic('holdem');
    return () => stopGameMusic();
  }, []);
  return <HoldemGame />;
}
