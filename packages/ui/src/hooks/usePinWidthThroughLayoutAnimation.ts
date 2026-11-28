import React from 'react';
import { cancelWhenLayoutSettled, onLayoutAnimationStart, onWidthDragStart, runWhenLayoutSettled } from '@/lib/layoutAnimation';

const ANIMATED_WIDTH_SIBLINGS = '[data-left-sidebar], [data-context-panel][data-zone-axis="width"]';

const targetWidthOf = (element: HTMLElement): number | null => {
  const declared = element.style.width;
  const pixels = /(-?\d+(?:\.\d+)?)px/.exec(declared);
  if (!pixels) return null;
  const width = Number(pixels[1]);
  return declared.includes('%') ? Math.min(width, element.parentElement?.clientWidth ?? width) : width;
};

const pendingWidthGrowth = (siblings: readonly HTMLElement[]): number => {
  let growth = 0;
  for (const element of siblings) {
    const target = targetWidthOf(element);
    if (target !== null) growth += target - element.getBoundingClientRect().width;
  }
  return growth;
};

export function usePinWidthThroughLayoutAnimation(): React.RefCallback<HTMLElement> {
  return React.useCallback((node: HTMLElement | null) => {
    if (!node) return;
    let animating = false;
    let dragging = false;
    let startWidth = 0;
    let pinnedWidth: number | null = null;
    let siblingWatch: MutationObserver | null = null;

    const unpin = () => {
      if (pinnedWidth === null) return;
      pinnedWidth = null;
      node.style.removeProperty('width');
      node.style.removeProperty('max-inline-size');
      node.style.removeProperty('inset-inline-end');
    };
    const repin = () => {
      if (!animating || dragging) return;
      const siblings = [...document.querySelectorAll<HTMLElement>(ANIMATED_WIDTH_SIBLINGS)];
      const growth = pendingWidthGrowth(siblings);
      const area = node.parentElement?.getBoundingClientRect().width ?? startWidth;
      const end = area - growth;
      const width = Math.round(Math.max(0, Math.min(startWidth, area, end)));
      if (pinnedWidth === null && Math.abs(growth) < 1) return;
      if (pinnedWidth === width) return;
      pinnedWidth = width;
      node.style.setProperty('inset-inline-end', 'auto');
      node.style.setProperty('max-inline-size', '100%');
      node.style.width = `${width}px`;
    };
    const settle = () => {
      animating = false;
      dragging = false;
      siblingWatch?.disconnect();
      siblingWatch = null;
      unpin();
    };
    const stopStart = onLayoutAnimationStart(() => {
      animating = true;
      startWidth = node.parentElement?.getBoundingClientRect().width ?? node.getBoundingClientRect().width;
      siblingWatch?.disconnect();
      siblingWatch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(repin);
      for (const sibling of document.querySelectorAll<HTMLElement>(ANIMATED_WIDTH_SIBLINGS)) {
        siblingWatch?.observe(sibling, { attributes: true, attributeFilter: ['style'] });
      }
      repin();
      runWhenLayoutSettled(settle);
    });
    const stopDrag = onWidthDragStart(() => {
      dragging = true;
      unpin();
    });
    return () => {
      stopStart();
      stopDrag();
      cancelWhenLayoutSettled(settle);
      settle();
    };
  }, []);
}
