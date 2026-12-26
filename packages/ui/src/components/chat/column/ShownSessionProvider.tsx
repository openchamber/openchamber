import React from 'react';
import { ChatColumnSessionContext } from '../chatColumnSession';
import { useShownSession } from './useShownSession';

export function ShownSessionProvider({ children }: { children: React.ReactNode }) {
    const { session } = useShownSession();
    return <ChatColumnSessionContext.Provider value={session}>{children}</ChatColumnSessionContext.Provider>;
}
