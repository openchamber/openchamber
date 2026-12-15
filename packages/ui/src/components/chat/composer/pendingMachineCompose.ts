import type { ComposeRequest } from '@openchamber/sdk';
import { create } from 'zustand';
import { getChatDraftIdentityKey, subscribeChatDraftDeletion, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import { appendWithLineBreaks } from './text';

type PendingMachineCompose = {
    pending: Map<string, Required<ComposeRequest>>;
    push: (target: ChatDraftIdentity, request: ComposeRequest) => void;
    consume: (key: string) => Required<ComposeRequest> | undefined;
};

export const usePendingMachineCompose = create<PendingMachineCompose>()((set, get) => ({
    pending: new Map(),
    push: (target, { text, mode = 'append' }) => {
        const key = getChatDraftIdentityKey(target);
        const pending = new Map(get().pending);
        const previous = pending.get(key);
        pending.set(key, previous && mode === 'append'
            ? { mode: previous.mode, text: appendWithLineBreaks(previous.text, text) }
            : { mode, text });
        set({ pending });
    },
    consume: (key) => {
        const entry = get().pending.get(key);
        if (!entry) return;
        const pending = new Map(get().pending);
        pending.delete(key);
        set({ pending });
        return entry;
    },
}));

subscribeChatDraftDeletion((target) => usePendingMachineCompose.getState().consume(getChatDraftIdentityKey(target)));
