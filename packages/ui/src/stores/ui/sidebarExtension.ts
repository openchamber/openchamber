import { getZoneView, resolveZoneActiveTab, zoneOfMode } from '@/lib/workspace/zones';
import { clampContextPanelRoots, touchContextPanelState, upsertContextPanelTab } from './contextPanelState';
import type { UIStore } from './types';

export const projectSidebarExtension = (
  { contextPanelByDirectory, contextSurfaceZones, sidebarExtension }: Pick<UIStore, 'contextPanelByDirectory' | 'contextSurfaceZones' | 'sidebarExtension'>,
  options?: { reveal?: boolean; forSharing?: boolean },
): UIStore['contextPanelByDirectory'] => {
  if (!sidebarExtension) return contextPanelByDirectory;
  const { directory, tab, sourceFallbackTabId } = sidebarExtension;
  const panel = touchContextPanelState(contextPanelByDirectory[directory], contextSurfaceZones);
  const zone = zoneOfMode(contextSurfaceZones, tab.mode);
  const active = getZoneView(panel, zone).isOpen ? resolveZoneActiveTab(panel, contextSurfaceZones, zone) : null;
  const sourceStillShown = options?.forSharing && sourceFallbackTabId === (active?.id ?? null);
  const reveal = options?.reveal ?? (sourceStillShown || !active);
  const restored = upsertContextPanelTab(panel, tab, contextSurfaceZones, { reveal });
  return clampContextPanelRoots({
    ...contextPanelByDirectory,
    [directory]: { ...restored, tabs: restored.tabs.map((entry) => entry.id === tab.id ? tab : entry) },
  }, 20);
};
