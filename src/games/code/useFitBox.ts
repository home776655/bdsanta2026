import { useEffect, useRef, useState } from 'react';

/**
 * Fits a fixed-aspect canvas inside a box. Observes the BOX (never the canvas) and returns the
 * display size in CSS px. The box must be `position: relative; flex: 1 1 0; min-height: 0;
 * overflow: hidden` and the canvas must sit in an `absolute; inset: 0` layer, so the displayed
 * size never feeds back into the box size (no growth loop, see ArcadeStage contract).
 */
export function useFitBox(aspect: number) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => {
      const bw = el.clientWidth;
      const bh = el.clientHeight;
      if (bw <= 0 || bh <= 0) return;
      let w = bw;
      let h = bw / aspect;
      if (h > bh) {
        h = bh;
        w = bh * aspect;
      }
      w = Math.floor(w);
      h = Math.floor(h);
      setSize((p) => (p.w === w && p.h === h ? p : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);
  return { boxRef, size };
}
