import { getZoneView, resolveZoneActiveTab, withZoneView, zoneOfMode } from '@/lib/workspace/zones';
import { clampContextPanelRoots, closeContextPanelTabs, touchContextPanelState, upsertContextPanelTab } from './contextPanelState';
import type { ContextZonePlacement } from '@/lib/workspace/zones';
import type { ContextPanelDirectoryState, ContextPanelTab, UIStore } from './types';

export const removeSidebarExtensionTab = (
  panel: ContextPanelDirectoryState,
  tab: ContextPanelTab,
  placement: ContextZonePlacement,
): ContextPanelDirectoryState => {
  const zone = zoneOfMode(placement, tab.mode);
  const wasShown = getZoneView(panel, zone).isOpen && resolveZoneActiveTab(panel, placement, zone)?.id === tab.id;
  const closed = closeContextPanelTabs(panel, [tab.id], placement);
  const fallback = wasShown ? resolveZoneActiveTab(closed, placement, zone) : null;
  return fallback ? withZoneView(closed, zone, { isOpen: true, activeTabId: fallback.id }) : closed;
};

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
