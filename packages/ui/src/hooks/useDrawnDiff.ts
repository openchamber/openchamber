import React from 'react';
import { createMeasuredHeights } from '@/lib/measuredHeights';

const diffHeights = createMeasuredHeights('openchamber.diff-heights.v1');
const heightKey = (source: string, width: number) => `${Math.round(width)}\n${source}`;

const linesDrawn = (preview: HTMLElement) => Array.from(preview.querySelectorAll('diffs-container'))
  .every((container) => container.shadowRoot?.querySelector('[data-line]'));

export function useDrawnDiff(source: string, ready: boolean) {
  const box = React.useRef<HTMLDivElement>(null);
  const preview = React.useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = React.useState(false);
  const [height, setHeight] = React.useState<number>();

  React.useLayoutEffect(() => {
    if (box.current && !(preview.current && linesDrawn(preview.current))) {
      setHeight(diffHeights.get(heightKey(source, box.current.clientWidth)));
    }
  }, [source]);

  React.useLayoutEffect(() => {
    const element = preview.current;
    if (!ready || !element) return;
    if (linesDrawn(element)) setDrawn(true);
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.height === 0 || !linesDrawn(element)) return;
      setDrawn(true);
      diffHeights.set(heightKey(source, entry.contentRect.width), entry.contentRect.height);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ready, source]);

  return { box, preview, drawn, height: drawn ? undefined : height };
}
