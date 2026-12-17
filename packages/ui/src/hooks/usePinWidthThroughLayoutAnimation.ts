import React from 'react';
import { cancelWhenLayoutSettled, onLayoutAnimationStart, onWidthDragStart, runWhenLayoutSettled } from '@/lib/layoutAnimation';

const ANIMATED_WIDTH_SIBLINGS = '[data-left-sidebar], [data-context-panel][data-zone-axis="width"], .oc-status-host > .oc-status-column';

const renderedWidthOf = (root: HTMLElement, selector: string): number | null => {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    const width = element.getBoundingClientRect().width;
    if (width > 0) return width;
  }
  return null;
};

const targetWidthOf = (element: HTMLElement): number | null => {
  const declared = element.style.width;
  if (declared.endsWith('rem')) {
    return parseFloat(declared) * parseFloat(getComputedStyle(document.documentElement).fontSize);
  }
  const pixels = /(-?\d+(?:\.\d+)?)px/.exec(declared);
  if (!pixels) return null;
  const width = Number(pixels[1]);
  return declared.includes('%') ? Math.min(width, element.parentElement?.clientWidth ?? width) : width;
};

type Growth = { total: number; beforeArea: number; afterArea: number };

const pendingGrowth = (area: DOMRect): Growth => {
  const growth: Growth = { total: 0, beforeArea: 0, afterArea: 0 };
  for (const element of document.querySelectorAll<HTMLElement>(ANIMATED_WIDTH_SIBLINGS)) {
    const target = targetWidthOf(element);
    if (target === null) continue;
    const rect = element.getBoundingClientRect();
    const delta = target - rect.width;
    growth.total += delta;
    if (rect.left + rect.width / 2 < area.left + area.width / 2) growth.beforeArea += delta;
    else growth.afterArea += delta;
  }
  return growth;
};

export function usePinWidthThroughLayoutAnimation(): React.RefCallback<HTMLElement> {
  return React.useCallback((node: HTMLElement | null) => {
    if (!node) return;
    let animating = false;
    let dragging = false;
    let startWidth = 0;
    let columnCap: number | null = null;
    let pinnedWidth: number | null = null;
    let anchor: 'left' | 'right' = 'left';
    let siblingWatch: MutationObserver | null = null;

    const unpin = () => {
      if (pinnedWidth === null) return;
      pinnedWidth = null;
      for (const property of ['width', 'left', 'right']) node.style.removeProperty(property);
    };
    const repin = () => {
      if (!animating || dragging) return;
      const area = node.parentElement?.getBoundingClientRect();
      if (!area) return;
      const growth = pendingGrowth(area);
      const end = area.width - growth.total;
      if (pinnedWidth === null) {
        if (Math.abs(growth.total) < 1) return;
        if (columnCap !== null && end >= columnCap - 0.5) return;
      }
      const nextAnchor = growth.beforeArea !== 0 && growth.afterArea === 0 ? 'right' : 'left';
      const width = Math.round(Math.max(0, end));
      if (pinnedWidth === width && anchor === nextAnchor) return;
      pinnedWidth = width;
      anchor = nextAnchor;
      node.style.removeProperty(anchor === 'left' ? 'right' : 'left');
      node.style.setProperty(anchor === 'left' ? 'right' : 'left', 'auto');
      node.style.setProperty(anchor, '0px');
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
      const columnWidth = renderedWidthOf(node, '.chat-message-column') ?? renderedWidthOf(node, '.chat-input-column');
      columnCap = columnWidth !== null && columnWidth < startWidth - 1 ? columnWidth : null;
      siblingWatch?.disconnect();
      siblingWatch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(repin);
      for (const sibling of document.querySelectorAll<HTMLElement>(ANIMATED_WIDTH_SIBLINGS)) {
        siblingWatch?.observe(sibling, { attributes: true, attributeFilter: ['style'] });
      }
      repin();
      runWhenLayoutSettled(settle);
    }, { phase: 'write' });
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
