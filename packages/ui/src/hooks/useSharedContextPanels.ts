import React from 'react';
import { isDesktopSafeStart } from '@/lib/desktopSafeStart';
import { isContextPanelMode, type ContextPanelMode } from '@/lib/surfaces/modes';
import type { ContextSurfaceDescriptor } from '@/lib/surfaces/registry';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { useUIStore } from '@/stores/useUIStore';

export const useSharedContextPanels = (directoryKey: string, surfaces: readonly ContextSurfaceDescriptor[]): void => {
  const workflowsEnabled = useUIStore(selectWorkflowsShown);
  const available = surfaces
    .map((surface) => surface.mode)
    .filter((mode) => mode !== 'workflows' || workflowsEnabled)
    .sort()
    .join('\n');
  const seenRef = React.useRef<{ directoryKey: string; modes: ContextPanelMode[] } | null>(null);

  React.useLayoutEffect(() => {
    if (!directoryKey || isDesktopSafeStart()) return;
    const modes = available.split('\n').filter(isContextPanelMode);
    const seen = seenRef.current;
    seenRef.current = { directoryKey, modes };
    const arrived = seen?.directoryKey === directoryKey ? modes.filter((mode) => !seen.modes.includes(mode)) : undefined;
    useUIStore.getState().showSharedContextPanels(directoryKey, modes, arrived);
  }, [available, directoryKey]);
};
