import React from 'react';
import { useWaitingPhase } from '@/hooks/useDurationTicker';
import { cn } from '@/lib/utils';
import { busyDotPhase, BUSY_DOT_PHASE_COUNT } from './busyDotPhase';

interface BusyDotsProps {
  className?: string;
}

export const BusyDots: React.FC<BusyDotsProps> = ({ className }) => {
  const phase = busyDotPhase(useWaitingPhase(true, BUSY_DOT_PHASE_COUNT));
  return (
    <>
      {' '}
      <span data-busy-dots="" className={cn('inline-flex', className)} aria-hidden="true">
        {phase.map((shown, dot) => (
          <span key={dot} className={shown ? undefined : 'invisible'}>.</span>
        ))}
      </span>
    </>
  );
};
