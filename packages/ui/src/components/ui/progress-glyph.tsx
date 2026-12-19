import React from 'react';

import { useSpinnerPhase } from '@/hooks/useDurationTicker';
import { cn } from '@/lib/utils';

const COLUMNS = 2;
const ROWS = 4;
const DOTS = COLUMNS * ROWS;

const dot = (index: number) => `M${(index % COLUMNS) * 4} ${(ROWS - 1 - Math.floor(index / COLUMNS)) * 3}h2v2h-2z`;
const LIT = Array.from({ length: DOTS + 1 }, (_, count) => Array.from({ length: count }, (_, index) => dot(index)).join(''));

export const ProgressGlyph: React.FC<{ className?: string }> = ({ className }) => {
  const lit = useSpinnerPhase(true, DOTS + 1, true);
  return (
    <svg viewBox="-3 0 12 12" className={cn('size-3 shrink-0', className)} data-progress-glyph="" aria-hidden="true">
      <path d={LIT[DOTS]} fill="currentColor" opacity="0.25" />
      <path d={LIT[lit]} fill="currentColor" />
    </svg>
  );
};
