import React from 'react';
import { create } from 'zustand';
import type { SquadPage } from '@/components/chat/column/LeadPool';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { isMobileWorkspaceOpenerReady, openMobileWorkspace } from '@/lib/mobileWorkspaceTabs';
import { useUIStore } from '@/stores/useUIStore';

type Jump = { runtime: string; sessionId: string; poolId?: string };
const useLeadJump = create<Jump | null>(() => null);
const dialogs = new Map<string, () => void>();

export function showLeadPage(sessionId: string, directory: string, poolId?: string) {
  useLeadJump.setState({ runtime: getRuntimeKey(), sessionId, poolId }, true);
  const ui = useUIStore.getState();
  ui.setWorkStatusOverlayOpen(false);
  const dialog = dialogs.get(sessionId);
  if (dialog) dialog();
  else if (isMobileWorkspaceOpenerReady()) openMobileWorkspace({ tab: 'lead' });
  else if (!ui.isMobile) ui.openContextSurface(directory, 'subagents');
}

function jumpFor(sessionId: string) {
  return (jump: Jump | null) => jump?.runtime === getRuntimeKey() && jump.sessionId === sessionId ? jump : null;
}

export function useLeadDialog(sessionId: string, enabled: boolean, setDialog: (value: boolean) => void) {
  React.useLayoutEffect(() => {
    if (!enabled) return;
    const open = () => setDialog(true);
    dialogs.set(sessionId, open);
    return () => { if (dialogs.get(sessionId) === open) dialogs.delete(sessionId); };
  }, [enabled, sessionId, setDialog]);
}

export function useLeadNavigation(sessionId: string, ready: boolean, select: (selection: 'overview' | SquadPage) => void) {
  const jump = useLeadJump(jumpFor(sessionId));
  React.useLayoutEffect(() => {
    if (!jump || (jump.poolId && !ready) || useLeadJump.getState() !== jump) return;
    useLeadJump.setState(null, true);
    select(jump.poolId ? { squads: true, entry: { poolId: jump.poolId, view: 'tasks' } } : 'overview');
  }, [jump, ready, select]);
}
