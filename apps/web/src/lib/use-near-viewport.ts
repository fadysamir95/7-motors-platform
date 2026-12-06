'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Becomes true (and stays true) once the element is within `margin` of the visible screen. Used to start a section's
 * data request only when the shopper is about to see it, instead of all at once when the page opens. Without
 * IntersectionObserver support it turns true on the first render, so nothing is ever left empty.
 */
export function useNearViewport<T extends Element>(margin = '600px') {
  const ref = useRef<T>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    if (near) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      Promise.resolve().then(() => setNear(true));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: margin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near, margin]);

  return [ref, near] as const;
}
