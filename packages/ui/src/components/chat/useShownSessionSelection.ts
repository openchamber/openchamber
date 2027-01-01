import React from 'react';

import { useShownAfter } from '@/hooks/useShownAfter';

type SessionSelection = { sessionId: string | null; directory: string | null };

const STARVED_SWITCH_MS = 300;
const NEVER = () => false;

export const useShownSessionSelection = <T extends SessionSelection>(
    target: T,
    newSessionDraftOpen = false,
    showsAtOnce: (shown: T, target: T) => boolean = NEVER,
): T => {
    const deferred = React.useDeferredValue(target);
    const settled = deferred.sessionId === target.sessionId
        || (newSessionDraftOpen && target.sessionId === null)
        || (deferred.sessionId === null && target.sessionId !== null)
        || (target.sessionId !== null && showsAtOnce(deferred, target));
    const starved = useShownAfter(!settled, STARVED_SWITCH_MS);
    return settled || (starved && target.sessionId !== null) ? target : deferred;
};
