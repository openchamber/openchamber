import React from 'react';
import type { useConversation } from '@/hooks/useConversation';

export const ConversationContext = React.createContext<ReturnType<typeof useConversation>>({
    allowed: false, start: () => {}, phase: null, duration: 0, running: false, instance: null,
    preferred: () => false,
});
