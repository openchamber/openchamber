import { subscribeClockTick } from '@/hooks/useDurationTicker';
import { isRightToLeft } from '@/lib/i18n';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

const MARKER = 'data-oc-shimmer';
const POSITION = 'background-position-x';
const PASS_MS = 2500;

export const shimmerPosition = (now: number, rtl: boolean): string => {
  const done = (now % PASS_MS) / PASS_MS;
  return `${Math.round((rtl ? done : 1 - done) * 1000) / 10}%`;
};

const nodes = new Set<HTMLElement>();
let stopClock: (() => void) | undefined;

const enabled = (): boolean => useSessionDisplayStore.getState().animatedActivityIndicators;

const place = (node: HTMLElement, now: number) => {
  node.style.setProperty(POSITION, shimmerPosition(now, isRightToLeft(node)));
};

const show = (node: HTMLElement) => {
  node.setAttribute(MARKER, '');
  place(node, Date.now());
};

const hide = (node: HTMLElement) => {
  node.removeAttribute(MARKER);
  node.style.removeProperty(POSITION);
};

const syncClock = () => {
  if (enabled() && nodes.size > 0) {
    stopClock ??= subscribeClockTick((now) => nodes.forEach((node) => place(node, now)));
    return;
  }
  stopClock?.();
  stopClock = undefined;
};

useSessionDisplayStore.subscribe((state, previous) => {
  if (state.animatedActivityIndicators === previous.animatedActivityIndicators) return;
  nodes.forEach(state.animatedActivityIndicators ? show : hide);
  syncClock();
});

export const createShimmerSlot = () => {
  let held: HTMLElement | undefined;
  return (node: HTMLElement | undefined) => {
    if (node === held) return;
    if (held) {
      nodes.delete(held);
      hide(held);
    }
    held = node;
    if (node) {
      nodes.add(node);
      if (enabled()) show(node);
    }
    syncClock();
  };
};
