import React from 'react';
import { onNextPaint } from '@/lib/timing/onNextPaint';
import { isZoneShown } from '@/lib/workspace/zones';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

type CardPlace = { visible: boolean; leavesAtOnce: boolean };

export const useGivesWayToPanel = (sessionId: string | null, docked: boolean, fitsSession: boolean): CardPlace => {
  const givesWay = useSessionUIStore((state) => {
    if (!docked || !state.currentSessionDirectory || state.currentSessionId === sessionId) return false;
    const ui = useUIStore.getState();
    if (ui.sharedContextPanels) return false;
    const panel = ui.contextPanelByDirectory[normalizeContextPanelDirectoryKey(state.currentSessionDirectory)];
    return isZoneShown(panel, ui.contextSurfaceZones, 'right');
  });
  const paintedSessionRef = React.useRef(sessionId);
  const switched = docked && paintedSessionRef.current !== sessionId;
  React.useLayoutEffect(() => {
    if (paintedSessionRef.current === sessionId) return;
    paintedSessionRef.current = null;
    return onNextPaint(() => { paintedSessionRef.current = sessionId; });
  }, [sessionId]);
  return { visible: fitsSession && !givesWay, leavesAtOnce: givesWay || (switched && !fitsSession) };
};
