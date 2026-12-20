import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/**
 * Reveals a block once when it scrolls into view. Falls back to visible
 * immediately when IntersectionObserver is missing or motion is reduced.
 */
export function useReveal<T extends HTMLElement = HTMLDivElement>(
  reducedMotion: boolean,
  threshold = 0.12
): { ref: RefObject<T>; visible: boolean } {
  const ref = useRef<T>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (reducedMotion || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin: '0px 0px -36px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [reducedMotion, threshold]);

  return { ref, visible };
}
