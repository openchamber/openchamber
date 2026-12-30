import React from 'react';
import type { Session } from '@/lib/opencode/model';
import type { UserModelChoice } from '@/lib/messages/userModelChoice';
import { readSessionRecordModel, sessionRecordModelKey } from '@/components/chat/sessionRecordModel';
import { useSelectionStore } from '@/sync/selection-store';

export const useFollowSessionRecordModel = (
    sessionId: string | null,
    record: Pick<Session, 'id' | 'model'> | undefined,
): boolean => {
    const providerId = record?.model?.providerID;
    const modelId = record?.model?.id;
    const variant = record?.model?.variant?.trim() || undefined;
    const recordChoice = React.useMemo<UserModelChoice | null>(() => (
        sessionId && providerId && modelId
            ? {
                id: `session:${record?.id ?? sessionId}`,
                agent: undefined,
                providerID: providerId,
                modelID: modelId,
                variant,
            }
            : null
    ), [modelId, providerId, record?.id, sessionId, variant]);
    const recordModelKey = recordChoice ? sessionRecordModelKey(recordChoice) : null;
    const recordSwitched = useSelectionStore((state) => (
        sessionId && recordModelKey ? state.isSessionModelSwitched(sessionId, recordModelKey) : false
    ));

    React.useEffect(() => {
        if (!sessionId || !recordChoice) return;
        readSessionRecordModel(sessionId, recordChoice, recordChoice).follow();
    }, [recordChoice, sessionId]);

    return recordSwitched;
};
