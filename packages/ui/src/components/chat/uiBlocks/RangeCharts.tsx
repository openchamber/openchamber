import React from 'react';
import { cn } from '@/lib/utils';
import { useBlockProps, type NodeProps } from './blockForm';
import { blockProps } from './catalog';
import { axisTicks } from './axisTicks';
import { formatWithUnit, plotColor, seriesOf, useChartPick } from './chartKit';
import { ChartFrame, Ruler } from './ChartFrame';

export function Heatmap({ props }: NodeProps) {
  const data = useBlockProps(blockProps.Heatmap, props);
  const rows = data ? seriesOf(data.series) : [];
  const columns = data?.labels.length ?? 0;
  const pick = useChartPick(rows.length * columns);
  if (!data || !rows.length) return null;
  let low = Infinity;
  let high = -Infinity;
  let peak = 0;
  rows.forEach((row, i) => row.values.forEach((value, j) => {
    if (value === null || j >= columns) return;
    low = Math.min(low, value);
    if (value > high) {
      high = value;
      peak = i * columns + j;
    }
  }));
  const active = pick.active ?? peak;
  const describe = (index: number) => {
    const row = rows[Math.floor(index / columns)];
    const column = index % columns;
    const value = row.values[column];
    return `${row.name} · ${data.labels[column]} · ${value == null ? '–' : formatWithUnit(value, data.unit)}`;
  };
  const longest = rows.flatMap((_, i) => data.labels.map((__, j) => describe(i * columns + j)))
    .reduce((left, right) => (right.length > left.length ? right : left), '');
  return (
    <ChartFrame className="flex flex-col gap-2 typography-meta tabular-nums">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="grid min-w-0 break-words">
          <span className="invisible [grid-area:1/1]" aria-hidden="true">{longest}</span>
          <span className="[grid-area:1/1]">{describe(active)}</span>
        </span>
        {low < high && <span className="inline-flex items-center gap-2 text-muted-foreground" dir="ltr">
          {formatWithUnit(low, data.unit)}
          <span className="h-2 w-16 rounded-sm" style={{ background: `linear-gradient(90deg,color-mix(in srgb,${plotColor(0)} 12%,transparent),${plotColor(0)})` }} />
          {formatWithUnit(high, data.unit)}
        </span>}
      </div>
      <div className="overflow-x-auto" dir="ltr">
        <div className="oc-chart-enter grid items-center gap-1 typography-micro text-muted-foreground [--heat-cell:1.375rem] pointer-coarse:[--heat-cell:2.25rem]"
          style={{ gridTemplateColumns: `max-content repeat(${columns},minmax(var(--heat-cell),1fr))` }}>
          <span />
          {data.labels.map((label, j) => <span key={j} dir="auto" className="truncate text-center" title={label}>{label}</span>)}
          {rows.map((row, i) => (
            <React.Fragment key={i}>
              <span dir="auto" className="max-w-32 truncate pe-1" title={row.name}>{row.name}</span>
              {data.labels.map((_, j) => {
                const value = row.values[j];
                const index = i * columns + j;
                const level = high === low ? 1 : ((value ?? low) - low) / (high - low);
                return <button key={j} type="button" aria-label={describe(index)} aria-pressed={pick.pin === index} {...pick.events(index)}
                  className={cn('h-7 rounded transition-opacity motion-reduce:transition-none', index === pick.active && 'ring-1 ring-inset ring-foreground')}
                  style={{ background: value == null ? undefined : `color-mix(in srgb,${plotColor(0)} ${12 + 88 * level}%,transparent)` }} />;
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
    </ChartFrame>
  );
}

type Interval = { label: string; start: number; end: number; total?: boolean; delta?: number };

function decimalPlaces(value: number) {
  const [mantissa, exponent] = String(value).split('e');
  return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent ?? 0));
}

function addAmounts(a: number, b: number) {
  const digits = Math.max(decimalPlaces(a), decimalPlaces(b));
  return digits > 0 && digits <= 100 ? Number((a + b).toFixed(digits)) : a + b;
}

function Ranges({ rows, unit, waterfall = false }: { rows: Interval[]; unit?: string; waterfall?: boolean }) {
  const pick = useChartPick(rows.length);
  const ends = rows.flatMap(({ start, end }) => [start, end]);
  const min = Math.min(...ends);
  const max = Math.max(...ends);
  const ticks = axisTicks(min, max);
  const span = ticks[ticks.length - 1] - ticks[0] || 1;
  const at = (v: number) => `${100 * (v - ticks[0]) / span}%`;
  const show = (value: number) => formatWithUnit(value, unit);
  const detail = (row: Interval) => `${row.label} · ${row.total ? show(row.end) : `${show(row.start)} → ${show(row.end)}`}`;
  const selected = pick.active === null ? null : rows[pick.active];
  const summary = waterfall ? `${show(rows[0].end)} → ${show(rows[rows.length - 1].end)}` : `${show(min)} → ${show(max)}`;
  return (
    <ChartFrame dir="ltr" className="flex flex-col gap-3 typography-meta tabular-nums">
      <div className="truncate text-end" title={selected ? detail(selected) : summary}>{selected ? detail(selected) : summary}</div>
      <div className="grid grid-cols-[fit-content(32%)_minmax(6rem,1fr)_fit-content(30%)] items-center gap-x-2 gap-y-3 overflow-x-auto">
        <Ruler ticks={ticks} className="col-start-2" /><span />
        {rows.map((row, i) => {
          const amount = row.delta ?? addAmounts(row.end, -row.start);
          const color = waterfall && !row.total ? plotColor(amount < 0 ? 1 : 2) : plotColor(0);
          return (
            <React.Fragment key={i}>
              <span className="break-words" dir="auto">{row.label}</span>
              <button type="button" className="relative h-6" aria-label={detail(row)} aria-pressed={pick.pin === i} {...pick.events(i)}>
                {ticks.map((tick) => <span key={tick} className="absolute inset-y-0 w-px bg-edge-muted" style={{ left: at(tick) }} />)}
                <span className="oc-bar-grow absolute inset-y-1 rounded-sm transition-opacity motion-reduce:transition-none"
                  style={{
                    left: at(Math.min(row.start, row.end)), width: `${100 * Math.abs(row.end - row.start) / span}%`,
                    transformOrigin: amount < 0 ? 'right' : 'left', animationDelay: `${Math.min(i, 12) * 40}ms`,
                    background: waterfall || pick.active === i ? color : `color-mix(in srgb,${color} 42%,transparent)`,
                    borderInlineStart: waterfall && amount ? undefined : `2px solid ${color}`,
                    opacity: pick.active === null || pick.active === i ? 1 : 0.55,
                  }} />
                {waterfall && i < rows.length - 1 && <span className="absolute top-[calc(100%-4px)] h-5 border-s border-dashed border-muted-foreground" style={{ left: at(row.end) }} />}
              </button>
              <span className="text-end font-medium break-words">{waterfall && !row.total && amount > 0 ? '+' : ''}{show(amount)}</span>
            </React.Fragment>
          );
        })}
      </div>
    </ChartFrame>
  );
}

export function Waterfall({ props }: NodeProps) {
  const value = useBlockProps(blockProps.Waterfall, props);
  if (!value) return null;
  let end = value.start;
  const rows: Interval[] = [{ label: value.startLabel, start: 0, end, total: true }];
  for (const change of value.changes) {
    const start = end;
    end = addAmounts(start, change.delta);
    rows.push({ label: change.label, start, end, delta: change.delta });
  }
  rows.push({ label: value.endLabel, start: 0, end, total: true });
  return <Ranges rows={rows} unit={value.unit} waterfall />;
}

export function Gantt({ props }: NodeProps) {
  const value = useBlockProps(blockProps.Gantt, props);
  return value && <Ranges rows={value.tasks} unit={value.unit} />;
}
