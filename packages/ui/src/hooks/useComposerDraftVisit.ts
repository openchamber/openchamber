import React from 'react';
import { getChatDraftIdentityKey, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';

type Scope = {
    identity: ChatDraftIdentity | null;
    draft: { draftId: number; target: 'chat' | 'project'; workDraftId?: string } | null;
    preparationsRef: React.RefObject<Map<string | null, { draftVisit?: symbol }>>;
};

export const useComposerDraftVisit = ({ identity, draft, preparationsRef }: Scope) => {
    const key = identity ? getChatDraftIdentityKey(identity) : null;
    const draftId = draft?.draftId ?? null;
    const draftTarget = draft?.target ?? null;
    const workDraftId = draft?.workDraftId ?? null;
    const visitRef = React.useRef(Symbol());
    React.useLayoutEffect(() => {
        const visit = visitRef.current;
        const preparations = preparationsRef.current;
        return () => {
            visitRef.current = Symbol();
            for (const [key, preparation] of preparations) {
                if (preparation.draftVisit === visit) preparations.delete(key);
            }
        };
    }, [draftId, draftTarget, key, preparationsRef, workDraftId]);
    return { draftKey: key, draftVisitRef: visitRef };
};
