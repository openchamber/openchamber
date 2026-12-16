import React from 'react';
import { cn } from '@/lib/utils';
import { formatNumber, lastPoint, linePath, plotColor, segmentsOf } from './chartKit';

type History = Array<number | null>;

export function Sparkline({ values, onPoint }: { values: History; onPoint?: (point: number | null) => void }) {
  const [pointed, setPointed] = React.useState<number | null>(null);
  const id = React.useId();
  const points = values.filter((point) => point !== null);
  if (!points.length) return <span>–</span>;
  const min = Math.min(...points);
  const span = Math.max(...points) - min;
  const x = (index: number) => values.length === 1 ? 50 : index * 100 / (values.length - 1);
  const y = (point: number) => span ? 32 - (point - min) * 32 / span : 16;
  const current = pointed !== null && pointed < values.length ? pointed : null;
  const active = current ?? lastPoint(values)?.index;
  const point = active == null ? null : values[active];
  const color = plotColor(0);
  const text = values.map((v) => v === null ? '–' : formatNumber(v)).join(', ');
  const move = (event: React.PointerEvent<HTMLSpanElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const index = Math.round(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * (values.length - 1));
    setPointed(index);
    onPoint?.(index);
  };
  return (
    <span dir="ltr" className={cn('oc-chart-enter relative block touch-pan-y', onPoint ? 'h-12 w-32 max-w-[45%]' : 'mx-1 my-1.5 h-6 w-24')}
      onPointerMove={move} onPointerDown={move} onPointerLeave={() => { setPointed(null); onPoint?.(null); }}>
      <span className="sr-only">{text}</span>
      <svg viewBox="0 0 100 32" className="h-full w-full overflow-visible" preserveAspectRatio="none" aria-hidden>
        <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor={color} stopOpacity={0.3} /><stop offset="1" stopColor={color} stopOpacity={0} />
        </linearGradient></defs>
        {segmentsOf(values).map((segment, i) => {
          const d = linePath(segment, x, y);
          return <React.Fragment key={i}>
            {onPoint && <path fill={`url(#${id})`} d={`${d} L${x(segment[segment.length - 1].index)},32 H${x(segment[0].index)} Z`} />}
            <path d={d} stroke={color} strokeWidth={1.8} fill="none" vectorEffect="non-scaling-stroke" strokeLinecap="round" />
          </React.Fragment>;
        })}
      </svg>
      {values.map((value, i) => value !== null && (active === i || (values[i - 1] == null && values[i + 1] == null)) && (
        <span key={i} className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${x(i)}%`, top: `${100 * y(value) / 32}%`, background: color }} />
      ))}
      {!onPoint && current !== null && <span className="pointer-events-none absolute inset-x-0 top-0 text-center typography-micro">
        <span className="rounded bg-surface-elevated px-1 tabular-nums before:content-[attr(data-value)]" aria-hidden data-value={point == null ? '–' : formatNumber(point)} />
      </span>}
    </span>
  );
}
