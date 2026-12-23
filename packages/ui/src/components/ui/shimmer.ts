import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';

const MARKER = 'data-oc-shimmer';
const nodes = new Set<HTMLElement>();

const mark = (node: HTMLElement, active: boolean) => node.toggleAttribute(MARKER, active);

useSessionDisplayStore.subscribe((state, previous) => {
  if (state.animatedActivityIndicators === previous.animatedActivityIndicators) return;
  nodes.forEach((node) => mark(node, state.animatedActivityIndicators));
});

export const createShimmerSlot = () => {
  let held: HTMLElement | undefined;
  return (node: HTMLElement | undefined) => {
    if (node === held) return;
    if (held) {
      nodes.delete(held);
      mark(held, false);
    }
    held = node;
    if (node) {
      nodes.add(node);
      mark(node, useSessionDisplayStore.getState().animatedActivityIndicators);
    }
  };
};
