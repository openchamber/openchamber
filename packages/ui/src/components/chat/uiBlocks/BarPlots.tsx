import React from 'react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { axisTicks } from './axisTicks';
import { formatWithUnit, plotColor, stripedFill, type Series, useChartPick } from './chartKit';
import { ChartFrame, Ruler } from './ChartFrame';

const shareText = (fraction: number) => fraction > 0 && fraction < 0.005 ? '<1%' : `${Math.round(100 * fraction)}%`;

type Data = { labels: string[]; series: Series[]; unit?: string; total: number | null; points: number[] };

export function Donut({ labels, series, unit, total }: Data & { total: number }) {
  const { t } = useI18n();
  const pick = useChartPick(labels.length);
  const slices = series[0].values.slice(0, labels.length).map((value) => value ?? 0);
  const current = pick.active;
  const center = current === null ? total : slices[current];
  const dim = (i: number) => current !== null && current !== i;
  return (
    <ChartFrame className="@container">
      <div className="flex flex-col items-center gap-3 @[26rem]:flex-row @[26rem]:gap-6">
        <div className="oc-chart-enter relative w-40 max-w-[50%] shrink-0">
          <svg viewBox="0 0 120 120" className="block w-full" aria-hidden>
            {slices.map((amount, i) => {
              const offset = slices.slice(0, i).reduce((sum, part) => sum + part, 0);
              const size = 100 * (amount / total);
              const gap = Math.min(0.65, size / 4);
              return <circle key={i} cx={60} cy={60} r={49} pathLength={100} transform="rotate(-90 60 60)"
                stroke={plotColor(i)} fill="none" strokeWidth={current === i ? 19 : 16}
                strokeDasharray={`${size - gap} ${100 - size + gap}`} strokeDashoffset={-100 * (offset / total)}
                className="cursor-pointer transition-opacity motion-reduce:transition-none" opacity={dim(i) ? 0.28 : 1}
                {...pick.events(i)} />;
            })}
          </svg>
          <div className="pointer-events-none absolute inset-[19%] flex flex-col justify-center text-center">
            <span className="truncate typography-meta text-muted-foreground">{current === null ? t('chat.uiBlock.chart.total') : labels[current]}</span>
            <span className={cn('truncate font-semibold tabular-nums', formatWithUnit(center, unit).length > 7 ? 'typography-meta' : 'text-xl')}>
              {formatWithUnit(center, unit)}
            </span>
          </div>
        </div>
        <div className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-2 typography-meta tabular-nums">
          {slices.map((amount, i) => (
            <button key={i} type="button" aria-pressed={pick.pin === i} {...pick.events(i)}
              className={cn('col-span-full grid grid-cols-subgrid items-center py-1.5 text-start transition-opacity motion-reduce:transition-none pointer-coarse:min-h-9', dim(i) && 'opacity-50')}>
              <span className="size-2.5 rounded-[3px]" style={{ background: plotColor(i) }} />
              <span dir="auto" className="break-words">{labels[i]}</span>
              <span className="text-end font-semibold">{formatWithUnit(amount, unit)}</span>
              <span className="text-end text-muted-foreground">{shareText(amount / total)}</span>
            </button>
          ))}
        </div>
      </div>
    </ChartFrame>
  );
}

export function Bars({ labels, series, unit, total, points, focused }: Data & { focused: number | null }) {
  const single = series.length === 1;
  const largest = Math.max(...points);
  const ticks = axisTicks(Math.min(0, ...points), Math.max(0, largest));
  const low = ticks[0];
  const span = total ?? (ticks[ticks.length - 1] - low || 1);
  const suffix = !single && unit?.includes(' ') ? unit.match(/^[%°]/)?.[0] : unit;
  const fade = (index: number) => focused !== null && focused !== index;
  return (
    <div className="@container">
      <div className={cn('grid items-center gap-x-3 gap-y-3 typography-meta tabular-nums',
        single && '@[26rem]:grid-cols-[fit-content(36%)_minmax(0,1fr)_fit-content(35%)]')}>
        {labels.map((label, i) => {
          const values = series.map((row) => row.values[i] ?? null);
          const top = single && values[0] === largest;
          return (
            <div key={i} className={cn('grid grid-cols-[minmax(0,1fr)_fit-content(70%)] items-baseline gap-x-2 gap-y-1.5',
              single && '@[26rem]:col-span-full @[26rem]:grid-cols-subgrid @[26rem]:items-center')}>
              <span dir="auto" className={cn('break-words', top && 'font-semibold')}>{label}</span>
              <span className={cn('flex min-w-0 flex-wrap items-baseline justify-end gap-x-3 [overflow-wrap:anywhere]', single && '@[26rem]:order-last', top && 'font-semibold')}>
                {values.map((point, j) => (
                  <span key={j} className={cn('transition-opacity motion-reduce:transition-none', fade(j) && 'opacity-40')} style={{ color: single ? undefined : plotColor(j) }}>
                    {point === null ? '–' : formatWithUnit(point, suffix)}
                  </span>
                ))}
                {total !== null && values[0] !== null && <span className="text-muted-foreground">{shareText(values[0] / total)}</span>}
              </span>
              <div className={cn('col-span-full grid gap-1', single && '@[26rem]:col-span-1')}>
                {values.map((point, j) => {
                  const color = plotColor(j);
                  return (
                    <div key={j} className={cn('relative', single ? 'h-4' : 'h-2.5')}>
                      {low < 0 && <span className="absolute inset-y-0 w-px bg-edge-strong" style={{ insetInlineStart: `${100 * (-low / span)}%` }} />}
                      {point !== null && <div className={cn('oc-bar-grow absolute h-full transition-opacity motion-reduce:transition-none',
                        point < 0 ? 'rounded-s' : 'rounded-e', fade(j) && 'opacity-25')}
                        style={{
                          insetInlineStart: `${100 * ((Math.min(0, point) - low) / span)}%`,
                          width: `${100 * (Math.abs(point) / span)}%`, animationDelay: `${Math.min(i, 12) * 45}ms`,
                          background: single ? `linear-gradient(var(--oc-to-inline-end),color-mix(in srgb,${color} 42%,transparent),${color})`
                            : j === 0 ? stripedFill(color) : color,
                        }} />}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {total === null && <Ruler ticks={ticks} className={single ? '@[26rem]:col-start-2' : undefined} />}
      </div>
    </div>
  );
}
