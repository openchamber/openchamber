import React from 'react';
import type { useConversation } from '@/hooks/useConversation';

export const ConversationContext = React.createContext<ReturnType<typeof useConversation>>({
    allowed: false, start: () => {}, phase: null, muted: false, duration: 0, running: false, instance: null,
    detached: false, preferred: () => false,
});
