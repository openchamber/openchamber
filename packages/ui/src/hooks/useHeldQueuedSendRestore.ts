import React from 'react';
import { applyHeldQueuedSend, useHeldQueuedSendStore } from '@/stores/useHeldQueuedSendStore';

export const useHeldQueuedSendRestore = (draftKey: string | null, mailboxTarget: string | null): void => {
    const held = useHeldQueuedSendStore((state) => (draftKey ? state.held[draftKey] : undefined));
    React.useEffect(() => {
        if (!draftKey || !held) return;
        const send = useHeldQueuedSendStore.getState().take(draftKey);
        if (send) applyHeldQueuedSend(send, mailboxTarget);
    }, [draftKey, held, mailboxTarget]);
};
