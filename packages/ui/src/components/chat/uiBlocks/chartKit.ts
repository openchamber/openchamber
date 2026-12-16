import React from 'react';
import type { z } from 'zod';
import { seriesColor } from '../lib/visualKit';
import { blockNode, blockProps, type BlockValue } from './catalog';

export const InCardContext = React.createContext(false);

export const stripedFill = (color: string) => `repeating-linear-gradient(120deg,transparent 0 3px,${color} 3px 4.5px),color-mix(in srgb,${color} 28%,transparent)`;
export const plotColor = (index: number) => seriesColor(index + 1);
const numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 });
export const formatNumber = (value: number) => numberFormat.format(value).replace(/,/g, ' ');
export const unitSuffix = (unit?: string) => (!unit ? '' : /^[%°]/.test(unit) ? unit : ` ${unit}`);
export const unitLeads = (unit?: string) => unit === '$' || unit === '£';
export const formatWithUnit = (value: number, unit?: string) => (unitLeads(unit) ? `${unit}${formatNumber(value)}` : `${formatNumber(value)}${unitSuffix(unit)}`);

export type Series = z.infer<typeof blockProps.Series>;
export const seriesOf = (nodes: BlockValue[]): Series[] => nodes.flatMap((node) => {
  const series = blockProps.Series.safeParse(blockNode.safeParse(node).data?.props);
  return series.success ? [series.data] : [];
});

export const segmentsOf = (values: Array<number | null>) => {
  const segments: Array<Array<{ index: number; point: number }>> = [];
  let current: Array<{ index: number; point: number }> = [];
  values.forEach((point, index) => {
    if (point === null) {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push({ index, point });
    }
  });
  if (current.length) segments.push(current);
  return segments;
};

export const lastPoint = (values: Array<number | null>) => {
  for (let index = values.length - 1; index >= 0; index--) {
    const point = values[index];
    if (point !== null && point !== undefined) return { index, point };
  }
  return null;
};

export function linePath(segment: ReturnType<typeof segmentsOf>[number], x: (index: number) => number, y: (value: number) => number) {
  return segment.map(({ index, point }, i) => {
    if (!i) return `M${x(index)},${y(point)}`;
    const previous = segment[i - 1];
    if (segment.length < 4) return `L${x(index)},${y(point)}`;
    const dx = (x(index) - x(previous.index)) * 0.4;
    return `C${x(previous.index) + dx},${y(previous.point)} ${x(index) - dx},${y(point)} ${x(index)},${y(point)}`;
  }).join(' ');
}

export function useChartPick(count: number) {
  const [hover, setHover] = React.useState<number | null>(null);
  const [pin, setPin] = React.useState<number | null>(null);
  const index = hover ?? pin;
  return {
    active: index !== null && index < count ? index : null,
    events: (i: number) => ({
      onPointerEnter: (event: React.PointerEvent) => { if (event.pointerType === 'mouse') setHover(i); },
      onPointerLeave: () => setHover(null),
      onFocus: () => setHover(i),
      onBlur: () => setHover(null),
      onClick: () => setPin((current) => current === i ? null : i),
    }),
    pin,
  };
}

