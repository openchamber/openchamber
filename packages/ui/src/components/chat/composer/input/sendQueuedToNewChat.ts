import { buildQueuedAutoSendPayload, sendQueuedAutoSendPayload } from '@/hooks/useQueuedMessageAutoSend';
import { toast } from '@/components/ui';
import { CHAT_DRAFTS_STORAGE_KEY, readChatDraft } from '@/lib/chatDraftPersistence';
import type { useI18n } from '@/lib/i18n';
import { withoutShareLinkKeys } from '@/lib/received-pages/link';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { markQueuedSentByHand, reserveQueuedTransfer, type ReservedQueueTransfer } from '@/stores/messageQueuePanels';
import { getMessageQueueKey, isServerOwnedMessageQueue, readStoredQueues, useMessageQueueStore, type MessageQueueTarget, type PendingQueueItem, type QueuedMessage, type QueuedMessageSendConfig } from '@/stores/messageQueueStore';
import { flushDeferredStorage, getDeferredSafeStorage } from '@/stores/utils/safeStorage';
import { createSession, NothingToForkError, prepareForkFromLastCompletedTurn } from '@/sync/session-actions';
import { getAdmissionNavigationRevision } from '@/sync/session-ui-store';
import { isAmbiguousSendFailure } from '@/sync/send-failure-classification';
import type { ChatColumnActions } from '../../chatColumnSession';
import type { useComposerQueueActions } from './useComposerQueueActions';
import type { useComposerQueueState } from './useComposerQueueState';

type NewChatSend = {
    delivery: 'fork' | 'detach';
    target: MessageQueueTarget;
    messageId: string;
    pendingQueueItem?: PendingQueueItem;
    queueSignal: AbortSignal | null;
    selection: QueuedMessageSendConfig;
    takeForSend: ReturnType<typeof useComposerQueueState>['takeForSend'];
    restoreQueuedToDraft: ReturnType<typeof useComposerQueueActions>['restoreQueuedToDraft'];
    openSession: ChatColumnActions['openSession'];
    navigation?: number;
    t: ReturnType<typeof useI18n>['t'];
};

function recoveredDraftSaved(target: MessageQueueTarget, content: string) {
    try {
        const expected = getDeferredSafeStorage().getItem(CHAT_DRAFTS_STORAGE_KEY);
        flushDeferredStorage();
        const text = withoutShareLinkKeys(content).trimEnd();
        return Boolean(text && expected && window.localStorage.getItem(CHAT_DRAFTS_STORAGE_KEY) === expected
            && readChatDraft(target).text.includes(text));
    } catch {
        return false;
    }
}

export async function sendQueuedToNewChat({
    delivery, target, messageId, pendingQueueItem, queueSignal, selection, takeForSend, restoreQueuedToDraft, openSession, navigation, t,
}: NewChatSend) {
    if (target.runtimeKey !== getRuntimeKey()) return;
    const isCurrentRuntime = captureRuntimeInstance();
    const openChat = (id: string, directory: string) => ({
        action: {
            label: t('multirun.overview.card.openChat'),
            onClick: () => { if (isCurrentRuntime()) openSession(id, directory); },
        },
    });
    let fork;
    if (delivery === 'fork') {
        try {
            fork = await prepareForkFromLastCompletedTurn(target.sessionId, target);
        } catch (error) {
            if (isCurrentRuntime() && !queueSignal?.aborted) {
                toast.error(t(error instanceof NothingToForkError ? 'chat.chatInput.toast.forkNothingToFork' : 'chat.chatInput.toast.forkFailed'));
            }
            return;
        }
        if (!isCurrentRuntime() || queueSignal?.aborted) return;
    }
    let message: QueuedMessage | undefined;
    let destination: MessageQueueTarget | undefined;
    let transfer: ReservedQueueTransfer | undefined;
    let retire = false;
    try {
        if (isServerOwnedMessageQueue()) {
            [message] = await takeForSend(target, messageId, pendingQueueItem);
        } else {
            const queue = useMessageQueueStore.getState();
            const row = queue.getQueueForTarget(target).find((item) => item.id === messageId && !item.action && !item.scheduledTask);
            if (!row) return;
            const claim = await reserveQueuedTransfer(messageId, () => {
                if (queueSignal?.aborted || !isCurrentRuntime() || !queue.getSendableQueue(target).includes(row)) return false;
                flushDeferredStorage();
                const saved = readStoredQueues(window.localStorage.getItem('message-queue-store'));
                if (!saved?.[getMessageQueueKey(target)]?.some((item) => item.id === messageId)) throw new Error('Queue row was not saved');
                return true;
            });
            if (claim.kind !== 'reserved') {
                if (claim.kind === 'attempting') toast.error(t('chat.queuedMessage.transferBusy'));
                if (claim.kind === 'held') toast.error(t('chat.queuedMessage.transferHeld'),
                    claim.destination ? openChat(claim.destination, target.directory) : undefined);
                return;
            }
            message = row;
            transfer = claim;
            queue.markSending(target, messageId);
        }
        if (!message) return;
        const payload = buildQueuedAutoSendPayload([message]);
        if (!payload || !isCurrentRuntime()) throw new Error('Queued message is no longer available');
        const { providerID, modelID, agent, variant } = message.sendConfig ?? selection;
        const session = fork ? await fork() : await createSession(undefined, target.directory, undefined, undefined, {
            model: { providerID, id: modelID, variant }, agent,
        }, 'preserve', undefined, target.runtimeKey);
        if (!session || !isCurrentRuntime()) throw new Error('Could not create a new chat');
        destination = { ...target, directory: session.directory || target.directory, sessionId: session.id };
        if (transfer) await transfer.setDestination(session.id);
        if (!isCurrentRuntime()) throw new Error('Runtime changed before delivery');
        await sendQueuedAutoSendPayload(destination, payload, { providerID, modelID, agent, variant });
        retire = true;
    } catch (error) {
        if (!message) {
            toast.error(t('chat.queuedMessage.toast.takeFailed'));
            return;
        }
        restoreQueuedToDraft([message], target.runtimeKey);
        if (transfer) retire = recoveredDraftSaved(target, message.content);
        const uncertain = destination && isAmbiguousSendFailure(error);
        toast.error(t(uncertain ? 'chat.queuedMessage.transferUnconfirmed' : 'chat.queuedMessage.newChatFailed'),
            destination ? openChat(destination.sessionId, destination.directory) : undefined);
        return;
    } finally {
        if (transfer) {
            try {
                if (retire) await markQueuedSentByHand([messageId]).catch(console.warn);
                const queue = useMessageQueueStore.getState();
                const location = queue.locateQueuedMessage(target, messageId);
                if (retire) queue.removeFromQueue(location, messageId);
                queue.clearSending(location, messageId);
            } finally {
                await transfer.release();
            }
        }
    }
    if (queueSignal?.aborted || !isCurrentRuntime()) return;
    if (navigation !== undefined && navigation !== getAdmissionNavigationRevision()) return;
    openSession(destination.sessionId, destination.directory);
}
