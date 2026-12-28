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
    const visits = React.useRef(new Map<string | null, symbol>());
    const visitOf = React.useCallback((draftKey: string | null) => {
        let visit = visits.current.get(draftKey);
        if (!visit) {
            visit = Symbol();
            visits.current.set(draftKey, visit);
        }
        return visit;
    }, []);
    React.useLayoutEffect(() => {
        visits.current.delete(key);
        const preparations = preparationsRef.current;
        if (preparations.get(key)?.draftVisit) preparations.delete(key);
    }, [draftId, draftTarget, key, preparationsRef, workDraftId]);
    return { draftKey: key, visitOf };
};
