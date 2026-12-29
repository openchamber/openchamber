import { z } from 'zod';
import { carryShownSurfaces, contextPanelsSchema } from '@/lib/contextWindow/layoutState';
import { CONTEXT_SURFACES } from '@/lib/surfaces/registry';
import { isContextPanelMode, isPluginContextPanelMode, type ContextPanelMode } from '@/lib/surfaces/modes';
import {
  CONTEXT_ZONES,
  getZoneView,
  resolveZoneActiveTab,
  shownContextModes,
  withZoneView,
  zoneOfMode,
  zonePlacementSchema,
  type ContextZone,
  type ContextZonePlacement,
} from '@/lib/workspace/zones';
import type { ContextPanelDirectoryState, UIStore } from './types';
import { removeSidebarExtensionTab } from './sidebarExtension';
import { closeContextPanelTabs, upsertContextPanelTab, withoutForeignComparisons } from './contextPanelState';

type ContextPanels = Record<string, ContextPanelDirectoryState>;

export type SharedContextPanels = {
  open: ContextPanelMode[];
  remembered: { byDirectory: ContextPanels; placement: ContextZonePlacement };
};

type SharedState = Pick<UIStore, 'sharedContextPanels' | 'contextSurfaceZones'>;
type ShownPatch = Partial<Pick<UIStore, 'sharedContextPanels' | 'sharedPanelsFollowedChat'>>;

export const canShareContextPanel = (mode: ContextPanelMode): boolean => (
  isPluginContextPanelMode(mode) || (mode !== 'chat' && CONTEXT_SURFACES.some((surface) => surface.mode === mode))
);

export const sharedContextPanelsSchema = z.object({
  open: z.array(z.string().catch('')).catch([]).transform((modes) => modes.filter(isContextPanelMode).filter(canShareContextPanel)),
  remembered: z.object({
    byDirectory: contextPanelsSchema,
    placement: zonePlacementSchema,
  }),
}).nullable().catch(null);

const lastOpenedPerZone = (open: readonly ContextPanelMode[], placement: ContextZonePlacement): ContextPanelMode[] => (
  open.filter((mode, index) => !open.slice(index + 1).some((later) => zoneOfMode(placement, later) === zoneOfMode(placement, mode)))
);

export const sharedPanelInZone = (
  shared: SharedContextPanels,
  placement: ContextZonePlacement,
  zone: ContextZone,
): ContextPanelMode | undefined => shared.open.filter((mode) => zoneOfMode(placement, mode) === zone).at(-1);

export const startSharingPanels = (
  byDirectory: ContextPanels,
  placement: ContextZonePlacement,
  directory: string,
): SharedContextPanels => ({
  open: [...shownContextModes(byDirectory[directory], placement)].filter(canShareContextPanel),
  remembered: { byDirectory: withoutForeignComparisons(byDirectory), placement },
});

export const sharedPanelShown = (state: SharedState, mode: ContextPanelMode): ShownPatch => {
  const { sharedContextPanels: shared, contextSurfaceZones: placement } = state;
  if (!shared) return {};
  if (shared.open.includes(mode) || !canShareContextPanel(mode)) return { sharedPanelsFollowedChat: false };
  return { sharedPanelsFollowedChat: false, sharedContextPanels: { ...shared, open: lastOpenedPerZone([...shared.open, mode], placement) } };
};

export const sharedPanelClosed = (state: SharedState, mode: ContextPanelMode): Partial<SharedState> => {
  const { sharedContextPanels: shared } = state;
  if (!shared?.open.includes(mode)) return {};
  return { sharedContextPanels: { ...shared, open: shared.open.filter((other) => other !== mode) } };
};

export const sharedPanelMoved = (state: SharedState, mode: ContextPanelMode, placement: ContextZonePlacement): Partial<SharedState> => {
  const { sharedContextPanels: shared } = state;
  if (!shared?.open.includes(mode)) return {};
  return { sharedContextPanels: { ...shared, open: lastOpenedPerZone([...shared.open.filter((other) => other !== mode), mode], placement) } };
};

const showSurface = (
  panel: ContextPanelDirectoryState,
  mode: ContextPanelMode,
  placement: ContextZonePlacement,
): ContextPanelDirectoryState => {
  const tabs = panel.tabs.filter((tab) => tab.mode === mode);
  if (tabs.length === 0) return upsertContextPanelTab(panel, { mode }, placement);
  const recent = tabs.reduce((best, tab) => (tab.touchedAt >= best.touchedAt ? tab : best));
  return withZoneView(panel, zoneOfMode(placement, mode), { isOpen: true, activeTabId: recent.id });
};

export const sharedPanelsAfterRailMove = (
  state: SharedState & Pick<UIStore, 'contextPanelByDirectory'>,
  placement: ContextZonePlacement,
): Partial<Pick<UIStore, 'sharedContextPanels' | 'contextPanelByDirectory'>> => {
  const { sharedContextPanels: shared, contextSurfaceZones: before } = state;
  if (!shared) return {};
  const open = lastOpenedPerZone(shared.open, placement);
  const carried = carryShownSurfaces(state.contextPanelByDirectory, before, placement);
  return {
    sharedContextPanels: { ...shared, open },
    contextPanelByDirectory: Object.fromEntries(Object.entries(carried).map(([directory, panel]) => {
      const shown = shownContextModes(state.contextPanelByDirectory[directory], before);
      return [directory, open.filter((mode) => shown.has(mode)).reduce((next, mode) => showSurface(next, mode, placement), panel)];
    })),
  };
};

export const restoreRememberedPanels = (
  state: Pick<UIStore, 'contextPanelByDirectory' | 'contextSurfaceZones' | 'agentWorkflowToolEnabled' | 'sidebarExtension'>,
  { remembered }: SharedContextPanels,
): UIStore['contextPanelByDirectory'] => {
  const placement = state.contextSurfaceZones;
  const restored = { ...state.contextPanelByDirectory };
  for (const [directory, saved] of Object.entries(carryShownSurfaces(remembered.byDirectory, remembered.placement, placement))) {
    const retired = state.agentWorkflowToolEnabled ? [] : saved.tabs.filter((tab) => tab.mode === 'workflows').map((tab) => tab.id);
    const slotted = state.sidebarExtension?.directory === directory ? state.sidebarExtension.tab : null;
    const available = closeContextPanelTabs(saved, retired, placement);
    const was = slotted ? removeSidebarExtensionTab(available, slotted, placement) : available;
    const now = state.contextPanelByDirectory[directory];
    const touchedAt = Date.now();
    if (!now) {
      restored[directory] = { ...was, touchedAt };
      continue;
    }
    let next: ContextPanelDirectoryState = { ...now, touchedAt };
    for (const zone of CONTEXT_ZONES) {
      next = withZoneView(next, zone, { isOpen: false });
      const tab = getZoneView(was, zone).isOpen ? resolveZoneActiveTab(was, placement, zone) : null;
      if (!tab) continue;
      if (next.tabs.some((other) => other.id === tab.id)) next = withZoneView(next, zone, { isOpen: true, activeTabId: tab.id });
      else if (tab.id !== tab.mode) next = upsertContextPanelTab(next, { ...tab, preview: false }, placement);
      else if (canShareContextPanel(tab.mode)) next = showSurface(next, tab.mode, placement);
    }
    restored[directory] = next;
  }
  return restored;
};
