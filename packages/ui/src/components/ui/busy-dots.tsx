import React from 'react';
import { useWaitingPhase } from '@/hooks/useDurationTicker';
import { busyDotPhase, BUSY_DOT_PHASE_COUNT } from './busyDotPhase';

export const BusyDots: React.FC = () => {
  const phase = busyDotPhase(useWaitingPhase(true, BUSY_DOT_PHASE_COUNT));
  return (
    <>
      {' '}
      <span data-busy-dots="" className="inline-flex" aria-hidden="true">
        {phase.map((shown, dot) => (
          <span key={dot} className={shown ? undefined : 'invisible'}>.</span>
        ))}
      </span>
    </>
  );
};
