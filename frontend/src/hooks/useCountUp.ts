import { useEffect, useRef, useState } from 'react';

/**
 * Smoothly counts a number from its previous value to the target value.
 * The first render counts up from zero unless the user prefers reduced motion.
 */
export function useCountUp(target: number, reducedMotion: boolean, durationMs = 650): number {
  const [value, setValue] = useState<number>(() => (reducedMotion ? target : 0));
  const previousRef = useRef<number>(reducedMotion ? target : 0);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (reducedMotion || typeof window === 'undefined') {
      previousRef.current = target;
      setValue(target);
      return;
    }

    const from = previousRef.current;
    if (from === target) {
      setValue(target);
      return;
    }

    const raf =
      typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame.bind(window)
        : (cb: FrameRequestCallback) => window.setTimeout(() => cb(Date.now()), 16);
    const caf =
      typeof window.cancelAnimationFrame === 'function'
        ? window.cancelAnimationFrame.bind(window)
        : (id: number) => window.clearTimeout(id);

    let done = false;
    let startTime: number | null = null;

    const finish = () => {
      if (done) return;
      done = true;
      if (frameRef.current !== null) {
        caf(frameRef.current);
        frameRef.current = null;
      }
      previousRef.current = target;
      setValue(target);
    };

    const tick = (now: number) => {
      if (done) return;
      if (startTime === null) startTime = now;
      const elapsed = Math.max(0, now - startTime);
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(from + (target - from) * eased);
      setValue(next);
      if (progress < 1) {
        frameRef.current = raf(tick);
      } else {
        finish();
      }
    };

    frameRef.current = raf(tick);
    // Safety net if animation frames are throttled (hidden tab or test environments).
    const fallbackTimer = window.setTimeout(finish, durationMs + 80);
    return () => {
      done = true;
      if (frameRef.current !== null) caf(frameRef.current);
      window.clearTimeout(fallbackTimer);
    };
  }, [target, reducedMotion, durationMs]);

  return value;
}
