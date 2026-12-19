import React from 'react';

import { ClockPausedContext } from '@/hooks/clockPausedContext';
import { createShimmerSlot } from './shimmer';

export const ShimmerText: React.FC<{ still?: boolean; className?: string; children: React.ReactNode }> = ({ still = false, className, children }) => {
  const clockPaused = React.useContext(ClockPausedContext);
  const paused = still || clockPaused;
  const [slot] = React.useState(createShimmerSlot);
  const attach = React.useCallback((node: HTMLSpanElement | null) => slot(paused ? undefined : (node ?? undefined)), [slot, paused]);
  return (
    <span ref={attach} className={className}>
      {children}
    </span>
  );
};
