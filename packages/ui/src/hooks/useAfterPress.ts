import React from 'react';
import { useLatestRef } from '@/hooks/useLatestRef';
import { runNextTask } from '@/lib/timing/runNextTask';

export function useAfterPress(active: boolean, run: () => void): () => void {
  const pressed = React.useRef(false);
  const waiting = React.useRef(false);
  const latest = useLatestRef(run);
  React.useEffect(() => {
    if (!active) return undefined;
    let cancel: (() => void) | null = null;
    const down = () => { pressed.current = true; };
    const up = () => {
      pressed.current = false;
      if (!waiting.current) return;
      waiting.current = false;
      cancel = runNextTask(() => latest.current());
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      cancel?.();
      pressed.current = false;
      waiting.current = false;
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, [active, latest]);
  return React.useCallback(() => {
    if (pressed.current) waiting.current = true;
    else latest.current();
  }, [latest]);
}
