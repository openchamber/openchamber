import type { Message, Session } from '@/lib/opencode/model';
import { isAutoModel } from '@/lib/routing/autoModel';
import { spaceOfferAllows, useActiveSpaceTarget, useSpaceModelOffer } from '@/lib/spaces/space-model-offer';
import { useConfigStore } from '@/stores/useConfigStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionSelector } from '@/sync/live-session-hooks';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionMessagesSelector } from '@/sync/session-message-hooks';
import { useSessionStatus, useSessionStatusSnapshotReady } from '@/sync/session-request-hooks';
import { useAgentMissingFromCatalog, useModelMissingFromCatalog } from '../../agentAvailability';

const neverIdled = (session: Session | undefined): boolean => session?.time.idle === undefined;
const hasReply = (messages: Message[]): boolean => messages.some((message) => message.role === 'assistant');
const hasPromptAfterReply = (messages: Message[]): boolean => {
    const firstReply = messages.findIndex((message) => message.role === 'assistant');
    return firstReply !== -1 && messages.slice(firstReply).some((message) => message.role === 'user');
};

const useFirstTurnOpen = (sessionId: string | null, directory: string | undefined): boolean => {
    const liveNeverIdled = useSessionSelector(sessionId, directory, neverIdled);
    const listedNeverIdled = useGlobalSessionsStore((state) => sessionId !== null && neverIdled(state.entityById.get(sessionId)));
    const unfinished = liveNeverIdled && listedNeverIdled;
    const status = useSessionStatus(sessionId ?? '', directory);
    const statusKnown = useSessionStatusSnapshotReady(directory, sessionId ?? undefined);
    const running = status ? status.type !== 'idle' : !statusKnown;
    const pastFirstTurn = useSessionMessagesSelector(unfinished && sessionId ? sessionId : '', directory, running ? hasPromptAfterReply : hasReply);
    return unfinished && !pastFirstTurn;
};

const useUnsentPick = (sessionId: string | null): boolean => useSelectionStore((state) => (
    sessionId !== null && (state.getSessionModelPick(sessionId) !== null || state.getSessionAgentPick(sessionId) !== null)
));

const recordedProvider = (session: Session | undefined): string | undefined => session?.model?.providerID;
const recordedModel = (session: Session | undefined): string | undefined => session?.model?.id;

const useRecordedModelGone = (sessionId: string | null, directory: string | undefined): boolean => useModelMissingFromCatalog(
    undefined,
    useSessionSelector(sessionId, directory, recordedProvider),
    useSessionSelector(sessionId, directory, recordedModel),
);

const useSelectionUnavailable = (sessionId: string | null): boolean => {
    const providerId = useConfigStore((state) => (sessionId ? state.currentProviderId : undefined));
    const modelId = useConfigStore((state) => (sessionId ? state.currentModelId : undefined));
    const configAgentName = useConfigStore((state) => (sessionId ? state.currentAgentName : undefined));
    const sessionAgentName = useSelectionStore((state) => (sessionId ? state.getSessionAgentSelection(sessionId) : null));
    const modelMissing = useModelMissingFromCatalog(undefined, providerId, modelId);
    const agentMissing = useAgentMissingFromCatalog(sessionAgentName || configAgentName);
    const spaceTarget = useActiveSpaceTarget();
    const offer = useSpaceModelOffer(sessionId ? spaceTarget : null);
    const refusedBySpace = Boolean(providerId) && !spaceOfferAllows(offer, providerId ?? '');
    return modelMissing || refusedBySpace || (agentMissing && !isAutoModel(providerId, modelId));
};

export const useModelLineRests = (sessionId: string | null, directory: string | undefined): boolean => {
    const firstTurnOpen = useFirstTurnOpen(sessionId, directory);
    const unsentPick = useUnsentPick(sessionId);
    const recordedModelGone = useRecordedModelGone(sessionId, directory);
    const selectionUnavailable = useSelectionUnavailable(sessionId);
    return sessionId !== null && !firstTurnOpen && !unsentPick && !recordedModelGone && !selectionUnavailable;
};
