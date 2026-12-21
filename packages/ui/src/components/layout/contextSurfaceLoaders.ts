import { isPluginContextPanelMode } from '@/lib/surfaces/modes';
import type { ContextPanelMode } from '@/stores/useUIStore';

export const loadGitView = () => import('@/components/views/GitView').then((m) => ({ default: m.GitView }));
export const loadWalkthroughView = () => import('@/components/views/walkthrough/WalkthroughView').then((m) => ({ default: m.WalkthroughView }));
export const loadDiffView = () => import('@/components/views/DiffView').then((m) => ({ default: m.DiffView }));
export const loadFilesView = () => import('@/components/views/FilesView').then((m) => ({ default: m.FilesView }));
export const loadGuestPanelContent = () => import('./GuestPanelContent').then((module) => ({ default: module.GuestPanelContent }));

const preloadedSurfaceModes = new Set<string>();

export const preloadContextSurface = (mode: ContextPanelMode): void => {
  if (preloadedSurfaceModes.has(mode)) return;
  const loader = mode === 'git'
    ? loadGitView
    : mode === 'walkthrough'
      ? loadWalkthroughView
      : mode === 'diff'
        ? loadDiffView
        : mode === 'file'
          ? loadFilesView
          : isPluginContextPanelMode(mode)
            ? loadGuestPanelContent
            : null;
  if (!loader) return;
  preloadedSurfaceModes.add(mode);
  void loader().catch(() => {
    preloadedSurfaceModes.delete(mode);
  });
};
