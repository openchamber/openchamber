import React from 'react';

import { useChatColumnPlace } from '@/hooks/useEffectiveDirectory';
import { useGuestScopeOf } from '@/hooks/useGuestScopeSync';
import { GuestMachine } from '@/lib/guests/GuestMachine';
import { ChatGuestScopeContext } from '@/lib/guests/machine-scope-context';
import { nodeIdOfLocation } from '@/lib/locations/location';

export const ChatGuestMachine: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { sessionId, directory } = useChatColumnPlace();
    const paths = useGuestScopeOf(directory, sessionId);
    const nodeId = nodeIdOfLocation(directory);
    const scope = React.useMemo(() => ({ nodeId, sessionId, directory, paths }), [directory, nodeId, paths, sessionId]);
    return (
        <GuestMachine nodeId={nodeId}>
            <ChatGuestScopeContext.Provider value={scope}>{children}</ChatGuestScopeContext.Provider>
        </GuestMachine>
    );
};
