import React from 'react';
import { readAgentStatus, rememberAgentStatus } from '@/components/chat/composer/state/agentStatusMemory';
import { selectRecordedAgent } from '@/lib/sessionIdentity';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionSelector } from '@/sync/sync-context';

export const useLastAgentStatus = ({ sessionId, directory, settled, status }: {
    sessionId: string | null;
    directory: string | undefined;
    settled: boolean;
    status: string | undefined;
}): string | undefined => {
    const recordedAgent = useSessionSelector(sessionId, directory, selectRecordedAgent);
    const pickedAgent = useSelectionStore((state) => (sessionId ? state.getSessionAgentPick(sessionId) : null));
    const basis = JSON.stringify([recordedAgent ?? null, pickedAgent]);
    React.useEffect(() => {
        if (sessionId && settled) rememberAgentStatus(sessionId, basis, status);
    }, [basis, sessionId, settled, status]);
    return settled ? status : readAgentStatus(sessionId, basis);
};
