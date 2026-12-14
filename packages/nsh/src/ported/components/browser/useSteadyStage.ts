import { useEffect, useRef, useState } from "../../../state/hooks/react";

const growStep = 240;
const dragRestMs = 90;

export function pinnedPageWidth(pinned: number | null, settled: number, stage: number): number {
  const held = pinned ?? settled;
  return stage <= held ? held : Math.ceil(stage) + growStep;
}

export function pageWidthAtStart(settled: number, zoneFrom: number | null, zoneTo: number | null): number {
  const growth = zoneFrom !== null && zoneTo !== null ? zoneTo - zoneFrom : 0;
  return growth > 0 ? settled + growth : settled;
}

type StageSize = { width: number; height: number };
type StageLayout = {
  zoneSize: () => number | null;
  isAnimating: () => boolean;
  onAnimationStart: (listener: () => void) => () => void;
  onWidthDragStart: (listener: () => void) => () => void;
  whenSettled: (listener: () => void) => void;
  cancelWhenSettled: (listener: () => void) => void;
};

export function useSteadyStage(bounds: StageSize | null, layout: StageLayout, sized: boolean) {
  const [stageSize, setStageSize] = useState<StageSize>({ width: 0, height: 0 });
  const [pageWidth, setPageWidth] = useState<number | null>(null);
  const sizedRef = useRef(sized);
  sizedRef.current = sized;
  const onBounds = useRef<((size: StageSize) => void) | null>(null);

  useEffect(() => {
    let latest: StageSize | null = null;
    let settledWidth = 0;
    let settledZone = layout.zoneSize();
    let pinned: number | null = null;
    let dragging = false;
    let restTimer: ReturnType<typeof setTimeout> | undefined;
    const pin = (width: number | null) => {
      pinned = width;
      setPageWidth(width);
    };
    const settle = () => {
      dragging = false;
      clearTimeout(restTimer);
      if (pinned !== null) pin(null);
      settledZone = layout.zoneSize();
      if (!latest) return;
      const next = latest;
      settledWidth = next.width;
      setStageSize((current) => (current.width === next.width && current.height === next.height ? current : next));
    };
    onBounds.current = (size) => {
      latest = size;
      if (settledWidth === 0) settledWidth = size.width;
      if (dragging) {
        clearTimeout(restTimer);
        restTimer = setTimeout(() => {
          if (!sizedRef.current && latest) pin(latest.width);
        }, dragRestMs);
      } else if (layout.isAnimating() && !sizedRef.current) {
        const finalWidth = pageWidthAtStart(settledWidth, settledZone, layout.zoneSize());
        const next = pinnedPageWidth(Math.max(pinned ?? settledWidth, finalWidth), settledWidth, size.width);
        if (next !== pinned) pin(next);
      }
      layout.whenSettled(settle);
    };
    const stopAnimation = layout.onAnimationStart(() => {
      if (sizedRef.current || settledWidth === 0 || pinned !== null) return;
      pin(pageWidthAtStart(settledWidth, settledZone, layout.zoneSize()));
      layout.whenSettled(settle);
    });
    const stopDrag = layout.onWidthDragStart(() => { dragging = true; });
    return () => {
      onBounds.current = null;
      stopAnimation();
      stopDrag();
      clearTimeout(restTimer);
      layout.cancelWhenSettled(settle);
    };
  }, [layout, setPageWidth, setStageSize]);

  useEffect(() => {
    if (bounds) onBounds.current?.(bounds);
  }, [bounds, layout]);

  return { stageSize, pageWidth: sized ? null : pageWidth };
}
