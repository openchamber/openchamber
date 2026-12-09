import React from 'react';

import { MoveSessionDialog } from '@/components/session/MoveSessionDialog';
import { collectSessionMoveDescendants } from '@/components/session/sidebar/sessions/sessionSubtreeActions';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { machineProjectOfSession, useNodeMark } from '@/lib/locations/nodes-store';
import { useMachineSessionEvidence } from '@/lib/locations/useMachineSessionEvidence';
import { buildSessionTreeMoveMessages, requestSessionTreeMove, useIsSessionWorktreeMovePending } from '@/lib/worktrees/sessionWorktreeMove';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

const useMachineCheckout = (sessionId: string | null, directory: string): string | null => {
  const mark = useNodeMark(nodeIdOfLocation(directory));
  const projectID = useGlobalSessionsStore((state) => (sessionId ? state.entityById.get(sessionId)?.projectID ?? null : null));
  const sessions = useMachineSessionEvidence(Boolean(mark));
  return React.useMemo(
    () => machineProjectOfSession(mark, { directory, projectID }, sessions)?.directory ?? null,
    [directory, mark, projectID, sessions],
  );
};

export const useFolderGoneMove = (sessionId: string | null, directory: string) => {
    const { t } = useI18n();
    const [dialogOpen, setDialogOpen] = React.useState(false);
    const moving = useIsSessionWorktreeMovePending(sessionId ?? '');
    const nodeId = nodeIdOfLocation(directory);
    const machineCheckout = useMachineCheckout(sessionId, directory);
    const moveToMachineCheckout = () => {
        if (!machineCheckout || !sessionId) return;
        const root = useGlobalSessionsStore.getState().entityById.get(sessionId);
        if (!root) return;
        requestSessionTreeMove({
            kind: 'project',
            root,
            descendants: collectSessionMoveDescendants(root, []),
            sourceDirectory: directory,
            projectDirectory: machineCheckout,
            messages: buildSessionTreeMoveMessages(t, { success: 'sessions.moveSession.success', failure: 'sessions.moveSession.failed' }),
        });
    };
    const run = !sessionId ? null : nodeId ? (machineCheckout ? moveToMachineCheckout : null) : () => setDialogOpen(true);
    return {
        run,
        moving,
        label: nodeId ? t('chat.folderMissing.moveToCheckout') : t('chat.folderMissing.action'),
        dialog: dialogOpen && sessionId ? <MoveSessionDialog open onOpenChange={setDialogOpen} sessionId={sessionId} sourceDirectory={directory} /> : null,
    };
};
