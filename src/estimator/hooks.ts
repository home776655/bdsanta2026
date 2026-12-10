import { useCallback, useEffect, useRef, useState } from 'react';
import { ChiptuneSynth } from '../utils/chiptune';
import { createShakeDetector, sampleFromMotion } from './shake';

export type MotionState = 'unsupported' | 'needs-permission' | 'granted' | 'denied';

type MotionCtor = {
  requestPermission?: () => Promise<'granted' | 'denied'>;
};

function initialMotionState(): MotionState {
  if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') {
    return 'unsupported';
  }
  const c = DeviceMotionEvent as unknown as MotionCtor;
  return typeof c.requestPermission === 'function' ? 'needs-permission' : 'granted';
}

/** Listens to devicemotion and calls onShake on a detected shake. */
export function useShake(onShake: () => void, enabled: boolean) {
  const [state, setState] = useState<MotionState>(initialMotionState);
  const cb = useRef(onShake);
  cb.current = onShake;

  const request = useCallback(async () => {
    const c = DeviceMotionEvent as unknown as MotionCtor;
    try {
      const res = await c.requestPermission?.();
      setState(res === 'granted' ? 'granted' : 'denied');
    } catch {
      setState('denied');
    }
  }, []);

  // iOS 13+: permission needs a user gesture, so ask silently on the first tap anywhere.
  useEffect(() => {
    if (state !== 'needs-permission') return;
    const evs = ['pointerup', 'touchend', 'click'] as const;
    const off = () => evs.forEach((e) => document.removeEventListener(e, first, true));
    function first() {
      off();
      void request();
    }
    evs.forEach((e) => document.addEventListener(e, first, true));
    return off;
  }, [state, request]);

  useEffect(() => {
    if (!enabled || state !== 'granted') return;
    const det = createShakeDetector();
    const onMotion = (e: DeviceMotionEvent) => {
      if (det.feed(sampleFromMotion(e), performance.now())) cb.current();
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [enabled, state]);

  return { state, request };
}

export function vibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore
  }
}

export interface EstimatorSfx {
  shake(): void;
  tick(): void;
  thud(): void;
  win(): void;
}

/** SFX through the shared ChiptuneSynth (honors the global mute). No music. */
export function useEstimatorSfx(): EstimatorSfx {
  const ref = useRef<ChiptuneSynth | null>(null);
  const get = () => {
    if (!ref.current) ref.current = new ChiptuneSynth();
    return ref.current;
  };
  useEffect(
    () => () => {
      ref.current?.dispose();
      ref.current = null;
    },
    [],
  );
  const api = useRef<EstimatorSfx>({
    shake: () => get().playShoot(),
    tick: () => get().playBlip(false),
    thud: () => get().playHit(),
    win: () => get().playWin(),
  });
  return api.current;
}
