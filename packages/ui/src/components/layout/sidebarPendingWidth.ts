import { isLayoutAnimating } from '@/lib/layoutAnimation';

export const sidebarPendingWidth = (): number => {
  if (!isLayoutAnimating()) return 0;
  const sidebar = document.querySelector<HTMLElement>('[data-left-sidebar]');
  if (!sidebar) return 0;
  const targetAttr = sidebar.dataset.targetWidth;
  const targetWidth = targetAttr !== undefined && targetAttr !== ''
    ? Number(targetAttr)
    : Number.parseFloat(sidebar.style.width);
  return Math.round(sidebar.getBoundingClientRect().width - (Number.isFinite(targetWidth) ? targetWidth : 0));
};
