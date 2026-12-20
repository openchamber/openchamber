import React from 'react';
import { useInputStore } from '@/sync/input-store';
import { applyHeldQueuedSend, useHeldQueuedSendStore } from '@/stores/useHeldQueuedSendStore';

export const useHeldQueuedSendRestore = (draftKey: string | null, mailboxTarget: string | null): void => {
    const held = useHeldQueuedSendStore((state) => (draftKey ? state.held[draftKey] : undefined));
    React.useEffect(() => {
        if (!draftKey || !held) return;
        const send = useHeldQueuedSendStore.getState().take(draftKey);
        if (send) applyHeldQueuedSend(send, mailboxTarget);
    }, [draftKey, held, mailboxTarget]);
    React.useEffect(() => () => {
        if (!draftKey) return;
        const input = useInputStore.getState();
        const pending = input.getPendingSyntheticParts(mailboxTarget) ?? [];
        const sentBefore = pending.filter((part) => part.id);
        if (sentBefore.length === 0) return;
        const unsent = pending.filter((part) => !part.id);
        input.setPendingSyntheticParts(unsent.length > 0 ? unsent : null, mailboxTarget);
        useHeldQueuedSendStore.getState().hold(draftKey, { goal: null, synthetic: sentBefore });
    }, [draftKey, mailboxTarget]);
};
