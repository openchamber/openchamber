import React from 'react';
import { cn } from '@/lib/utils';
import { formatNumber, InCardContext } from './chartKit';

export function ChartFrame({ className, ...props }: React.ComponentProps<'div'>) {
  const inCard = React.useContext(InCardContext);
  return <div {...props} className={cn('min-w-0', className, !inCard && 'oc-box')} />;
}

export function Ruler({ ticks, className }: { ticks: number[]; className?: string }) {
  const labels = ticks.map(formatNumber);
  const endpointsOnly = labels.some((label) => label.length > 4);
  const last = labels.length - 1;
  return (
    <div className={cn('@container relative h-5 typography-micro text-muted-foreground tabular-nums', className)}>
      {labels.map((label, i) => {
        const edge = i === 0 || i === last;
        if (endpointsOnly && !edge) return null;
        return (
          <span key={i} title={label} className={cn('absolute max-w-[49%] truncate', i === last ? 'end-0 text-end' : i === 0 ? 'start-0' : 'hidden text-center @[16rem]:block')}
            style={edge ? undefined : { insetInlineStart: `${100 * (i - 0.5) / last}%`, width: `${100 / last}%` }}>
            <bdi dir="ltr">{label.length > 8 ? ticks[i].toExponential(2) : label}</bdi>
          </span>
        );
      })}
    </div>
  );
}
