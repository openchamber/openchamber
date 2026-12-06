import React from 'react';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { navigateSessionHistory } from '@/lib/sessionNavigationHistory';

const MOUSE_BACK_BUTTON = 3;
const MOUSE_FORWARD_BUTTON = 4;

export const useMouseHistoryButtons = (): void => {
  React.useEffect(() => {
    if (isMobileSurfaceRuntime()) return;
    const handleMouseUp = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const delta = event.button === MOUSE_BACK_BUTTON ? -1 : event.button === MOUSE_FORWARD_BUTTON ? 1 : 0;
      if (delta === 0) return;
      if (navigateSessionHistory(delta)) event.preventDefault();
    };
    window.addEventListener('mouseup', handleMouseUp);
    return () => window.removeEventListener('mouseup', handleMouseUp);
  }, []);
};
