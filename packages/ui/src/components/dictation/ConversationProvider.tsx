import React from 'react';
import { useConversation } from '@/hooks/useConversation';
import { ConversationContext } from './ConversationContext';

export function ConversationProvider({ allowed, children }: React.PropsWithChildren<{ allowed: boolean }>) {
    const voice = useConversation(allowed);
    return <ConversationContext.Provider value={voice}>{children}</ConversationContext.Provider>;
}
