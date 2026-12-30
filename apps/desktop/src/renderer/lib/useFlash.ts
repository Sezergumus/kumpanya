import { useCallback, useEffect, useRef, useState } from 'react';

/** True for a moment after `flash()`, to show a check on the thing that was clicked. */
export function useFlash(ms = 1600) {
  const [on, setOn] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = useCallback(() => {
    setOn(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOn(false), ms);
  }, [ms]);
  return [on, flash] as const;
}
