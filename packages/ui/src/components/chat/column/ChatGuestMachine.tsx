import React from 'react';

import { useChatColumnPlace } from '@/hooks/useEffectiveDirectory';
import { useGuestScopeOf } from '@/hooks/useGuestScopeSync';
import { useChatColumnActions } from '@/components/chat/chatColumnSession';
import { GuestMachine } from '@/lib/guests/GuestMachine';
import { ChatGuestScopeContext } from '@/lib/guests/machine-scope-context';
import { useChatGuestScopeColumn } from '@/hooks/useChatGuestScopeColumn';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useSessionUIStore } from '@/sync/session-ui-store';

export const ChatGuestMachine: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { sessionId, directory } = useChatColumnPlace();
    const { pinned } = useChatColumnActions();
    const workDraftId = useSessionUIStore((state) => (
        !pinned && !sessionId && state.newSessionDraft?.open ? state.newSessionDraft.workDraftId ?? null : null
    ));
    const paths = useGuestScopeOf(directory, sessionId);
    const nodeId = nodeIdOfLocation(directory);
    const scopeValues = React.useMemo(() => ({ nodeId, sessionId, directory, paths, workDraftId }), [directory, nodeId, paths, sessionId, workDraftId]);
    const scope = useChatGuestScopeColumn(scopeValues);
    return (
        <GuestMachine nodeId={nodeId}>
            <ChatGuestScopeContext.Provider value={scope}>{children}</ChatGuestScopeContext.Provider>
        </GuestMachine>
    );
};
