import { isLayoutAnimating } from '@/lib/layoutAnimation';

export const sidebarPendingWidth = (): number => {
  if (!isLayoutAnimating()) return 0;
  const sidebar = document.querySelector<HTMLElement>('[data-left-sidebar]');
  if (!sidebar) return 0;
  return Math.round(sidebar.getBoundingClientRect().width - (Number.parseFloat(sidebar.style.width) || 0));
};
