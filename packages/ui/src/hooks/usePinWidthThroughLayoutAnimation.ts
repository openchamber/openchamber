import React from 'react';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { cancelWhenLayoutSettled, onLayoutAnimationStart, onWidthDragStart, runWhenLayoutSettled } from '@/lib/layoutAnimation';

const ANIMATED_WIDTH_SIBLINGS = '[data-left-sidebar], [data-context-panel][data-zone-axis="width"], .oc-status-host > .oc-status-column';

const FINAL_WIDTH_ATTRIBUTE = 'data-final-width';

export const hasFinalWidth = (element: Element): boolean => element.closest(`[${FINAL_WIDTH_ATTRIBUTE}]`) !== null;

const renderedWidthOf = (root: HTMLElement, selector: string): number | null => {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    const width = element.getBoundingClientRect().width;
    if (width > 0) return width;
  }
  return null;
};

const targetWidthOf = (element: HTMLElement): number | null => {
  const targetAttr = element.dataset.targetWidth;
  if (targetAttr !== undefined && targetAttr !== '') {
    const parsed = Number(targetAttr);
    if (Number.isFinite(parsed)) {
      const parentWidth = element.parentElement?.clientWidth;
      return parentWidth ? Math.min(parsed, parentWidth) : parsed;
    }
  }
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

const siblingTargetsKey = (siblings: readonly HTMLElement[]): string => {
  let key = '';
  for (let index = 0; index < siblings.length; index += 1) {
    const element = siblings[index];
    const targetAttr = element.dataset.targetWidth;
    key += `${targetAttr !== undefined ? `t:${targetAttr}` : `s:${element.style.width}`}|`;
  }
  return key;
};

const pendingGap = (gap: Element | null): number => {
  if (!gap) return 0;
  const style = getComputedStyle(gap);
  const target = Number.parseFloat(style.getPropertyValue('--oc-chat-gap'));
  const drawn = Number.parseFloat(style.width);
  return Number.isFinite(target) && Number.isFinite(drawn) ? target - drawn : 0;
};

const pendingGrowth = (area: DOMRect, siblings: readonly HTMLElement[], chatGap: Element | null): Growth => {
  const gap = pendingGap(chatGap);
  const growth: Growth = { total: gap, beforeArea: gap, afterArea: 0 };
  for (let index = 0; index < siblings.length; index += 1) {
    const element = siblings[index];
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
    let watchedSiblings: HTMLElement[] = [];
    let lastTargetsKey: string | null = null;
    let cancelWrapFrame: (() => void) | null = null;

    const cancelWrap = () => {
      cancelWrapFrame?.();
      cancelWrapFrame = null;
    };
    const unpin = () => {
      cancelWrap();
      if (pinnedWidth === null) return;
      pinnedWidth = null;
      for (const property of ['width', 'left', 'right']) node.style.removeProperty(property);
      node.removeAttribute(FINAL_WIDTH_ATTRIBUTE);
    };
    const repin = (force = false, holdStartWidth = false) => {
      if (!animating || dragging) return;
      if (cancelWrapFrame) {
        if (Math.abs((node.parentElement?.getBoundingClientRect().width ?? startWidth) - startWidth) < 1) return;
        cancelWrap();
      }
      const nextTargetsKey = siblingTargetsKey(watchedSiblings);
      if (!force && nextTargetsKey === lastTargetsKey) return;
      lastTargetsKey = nextTargetsKey;
      const area = node.parentElement?.getBoundingClientRect();
      if (!area) return;
      const growth = pendingGrowth(area, watchedSiblings, node.closest('.oc-chat-frame')?.previousElementSibling ?? null);
      const end = area.width - growth.total;
      if (pinnedWidth === null) {
        if (Math.abs(growth.total) < 1) return;
        if (columnCap !== null && end >= columnCap - 0.5) return;
      }
      const nextAnchor = growth.beforeArea !== 0 && growth.afterArea === 0 ? 'right' : 'left';
      const width = holdStartWidth ? startWidth : Math.round(Math.max(0, end));
      if (pinnedWidth === width && anchor === nextAnchor) return;
      pinnedWidth = width;
      anchor = nextAnchor;
      node.style.removeProperty(anchor === 'left' ? 'right' : 'left');
      node.style.setProperty(anchor === 'left' ? 'right' : 'left', 'auto');
      node.style.setProperty(anchor, '0px');
      node.style.width = `${width}px`;
      node.toggleAttribute(FINAL_WIDTH_ATTRIBUTE, !holdStartWidth);
      if (!holdStartWidth) return;
      const wrapAfterFirstPaint = () => {
        cancelWrapFrame = onNextFrame(() => {
          cancelWrapFrame = null;
          repin(true);
        });
      };
      cancelWrapFrame = onNextFrame(wrapAfterFirstPaint);
    };
    const settle = () => {
      animating = false;
      dragging = false;
      lastTargetsKey = null;
      watchedSiblings = [];
      siblingWatch?.disconnect();
      siblingWatch = null;
      unpin();
    };
    const stopStart = onLayoutAnimationStart(() => {
      animating = true;
      lastTargetsKey = null;
      startWidth = node.parentElement?.getBoundingClientRect().width ?? node.getBoundingClientRect().width;
      const columnWidth = renderedWidthOf(node, '.chat-message-column') ?? renderedWidthOf(node, '.chat-input-column');
      columnCap = columnWidth !== null && columnWidth < startWidth - 1 ? columnWidth : null;
      siblingWatch?.disconnect();
      watchedSiblings = [...document.querySelectorAll<HTMLElement>(ANIMATED_WIDTH_SIBLINGS)];
      siblingWatch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => repin(false));
      for (const sibling of watchedSiblings) {
        const hasTargetAttr = sibling.dataset.targetWidth !== undefined;
        siblingWatch?.observe(sibling, {
          attributes: true,
          attributeFilter: hasTargetAttr ? ['data-target-width'] : ['data-target-width', 'style'],
        });
      }
      repin(true, true);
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
