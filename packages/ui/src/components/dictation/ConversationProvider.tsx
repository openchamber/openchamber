import React from 'react';
import { useConversation } from '@/hooks/useConversation';
import { ConversationContext } from './ConversationContext';
import { useConversationRequests } from '@/hooks/useConversationRequests';
import type { Conversation } from '@/lib/voice/conversation';

function ConversationRequests({ conversation, sessionId }: { conversation: Conversation; sessionId: string }) {
    useConversationRequests(conversation, sessionId);
    return null;
}

export function ConversationProvider({ allowed, children }: React.PropsWithChildren<{ allowed: boolean }>) {
    const voice = useConversation(allowed);
    return <ConversationContext.Provider value={voice}>
        {voice.instance?.target.sessionId && (
            <ConversationRequests conversation={voice.instance} sessionId={voice.instance.target.sessionId} />
        )}
        {children}
    </ConversationContext.Provider>;
}
