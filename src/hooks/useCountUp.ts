import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../lib/reveal-on-scroll';

const DURATION_MS = 700;

/** Animates a displayed whole number from its previous value to `target`; jumps directly with reduced motion. */
export function useCountUp(target: number): number {
  const [value, setValue] = useState(target);
  const current = useRef(target);

  useEffect(() => {
    const from = current.current;
    if (from === target || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
      current.current = target;
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / DURATION_MS);
      const eased = 1 - (1 - progress) ** 3;
      current.current = Math.round(from + (target - from) * eased);
      setValue(current.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  return value;
}
