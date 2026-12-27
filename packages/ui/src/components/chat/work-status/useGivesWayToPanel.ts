import { isZoneShown } from '@/lib/workspace/zones';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

export const useGivesWayToPanel = (sessionId: string | null, docked: boolean): boolean => useSessionUIStore((state) => {
  if (!docked || !state.currentSessionDirectory || state.currentSessionId === sessionId) return false;
  const ui = useUIStore.getState();
  if (ui.sharedContextPanels) return false;
  const panel = ui.contextPanelByDirectory[normalizeContextPanelDirectoryKey(state.currentSessionDirectory)];
  return isZoneShown(panel, ui.contextSurfaceZones, 'right');
});
