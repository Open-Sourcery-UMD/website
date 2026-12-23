'use client';

import { useEffect, useRef } from 'react';

/** Calls `onEscape` when Escape is pressed, for as long as `active` holds */
export function useEscapeKey(active: boolean, onEscape: () => void) {
  // Callers pass a new function each render; this saves re-subscribing for it
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  });

  useEffect(() => {
    if (!active) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') latest.current();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [active]);
}
