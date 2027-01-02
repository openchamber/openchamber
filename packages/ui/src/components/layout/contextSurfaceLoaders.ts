import { preloadableComponent } from '@/hooks/useOnDemandComponent';
import { isPluginContextPanelMode } from '@/lib/surfaces/modes';
import type { ContextPanelMode } from '@/stores/useUIStore';

export const GitView = preloadableComponent(() => import('@/components/views/GitView'), (m) => m.GitView);
export const WalkthroughView = preloadableComponent(() => import('@/components/views/walkthrough/WalkthroughView'), (m) => m.WalkthroughView);
export const DiffView = preloadableComponent(() => import('@/components/views/DiffView'), (m) => m.DiffView);
export const FilesView = preloadableComponent(() => import('@/components/views/FilesView'), (m) => m.FilesView);
export const GuestPanelContent = preloadableComponent(() => import('./GuestPanelContent'), (m) => m.GuestPanelContent);

const SURFACES = new Map<ContextPanelMode, { preload: () => void }>([
  ['git', GitView],
  ['walkthrough', WalkthroughView],
  ['diff', DiffView],
  ['file', FilesView],
]);

export const preloadContextSurface = (mode: ContextPanelMode): void => {
  (isPluginContextPanelMode(mode) ? GuestPanelContent : SURFACES.get(mode))?.preload();
};
