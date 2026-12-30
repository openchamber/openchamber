import type { UserModelChoice } from '@/lib/messages/userModelChoice';
import { useSelectionStore } from '@/sync/selection-store';

export const sessionRecordModelKey = (choice: Pick<UserModelChoice, 'providerID' | 'modelID' | 'variant'>): string =>
    `${choice.providerID}/${choice.modelID}#${choice.variant ?? ''}`;

export const readSessionRecordModel = (sessionId: string, recordChoice: UserModelChoice | null, candidate: UserModelChoice) => {
    const key = recordChoice && candidate === recordChoice
        ? sessionRecordModelKey(recordChoice)
        : null;
    const selection = useSelectionStore.getState();
    const switched = key !== null && selection.isSessionModelSwitched(sessionId, key);
    const pick = selection.getSessionModelPick(sessionId);
    return {
        pick,
        outranksSaved: key !== null && (switched || !pick),
        follow: () => {
            if (!key) return;
            if (switched && pick) selection.captureSessionModelPickSettlement(sessionId, pick.providerId, pick.modelId)();
            selection.markSessionModelFollowed(sessionId, key);
        },
    };
};
