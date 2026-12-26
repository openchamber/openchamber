import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { SideChatRole } from '@/lib/messages/contextParts';
import { isPendingInboxMessage } from '@/sync/optimistic';
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { useBtwStore } from '@/stores/useBtwStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { isCachedTranscriptRecord } from '@/sync/transcript-cache';
import { useChatColumnActions, useChatSessionSelection } from '../chatColumnSession';
import { attachSyntheticContext } from '../lib/attachSyntheticContext';
import type { ChatMessageEntry } from '../lib/turns/types';
import { projectTurnRecords } from '../lib/turns/projectTurnRecords';
import { isHiddenUserMessage } from '../message/hiddenUserMessage';
import { deriveMessageRole } from '../message/messageRole';
import { listSelectableUnits } from '../messageSelection/selectableUnits';
import type { BtwForwardMessage, BtwForwardToMain } from './btwForwardContext';

export const addBtwForwardDrafts = (target: InlineCommentDraftTarget, messages: readonly BtwForwardMessage[]): boolean => {
    const added: string[] = [];
    for (const message of messages) {
        const draftId = useInlineCommentDraftStore.getState().addDraft(target, {
            source: 'chat-quote', fileLabel: '', startLine: 0, endLine: 0, code: message.text, language: '', text: '', sideChat: message.role,
        });
        if (!draftId) {
            const current = useInlineCommentDraftStore.getState();
            for (const id of added) current.removeDraft(target, id);
            return false;
        }
        added.push(draftId);
    }
    return added.length > 0;
};

const isForwardableRecord = (record: ChatMessageEntry): boolean => {
    if (isCachedTranscriptRecord(record.info)) return false;
    if (deriveMessageRole(record.info).isUser) return !isPendingInboxMessage(record.info) && !isHiddenUserMessage(record);
    const completed = record.info.role === 'assistant' ? record.info.time?.completed ?? 0 : 0;
    return completed > 0;
};

const completeTurnIds = (records: ChatMessageEntry[]): Set<string> => {
    const { turns } = projectTurnRecords(attachSyntheticContext(records), { mergeHiddenUserTurns: true });
    return new Set(turns.filter((turn) => (
        !isCachedTranscriptRecord(turn.userMessage.info)
        && !isPendingInboxMessage(turn.userMessage.info)
        && turn.assistantMessages.every((assistant) => isForwardableRecord(assistant))
    )).map((turn) => turn.turnId));
};

export const listBtwForwardMessages = (records: ChatMessageEntry[]): BtwForwardMessage[] => {
    const allowed = completeTurnIds(records);
    return listSelectableUnits(records)
        .filter((unit) => allowed.has(unit.key.slice(unit.key.indexOf(':') + 1)))
        .flatMap((unit) => (
            unit.forwardText ? [{ role: unit.kind === 'prompt' ? 'user' as const : 'assistant' as const, text: unit.forwardText }] : []
        ));
};

export type BtwForwardController = BtwForwardToMain & {
    forwardMany: (messages: readonly BtwForwardMessage[]) => boolean;
    canForward: boolean;
};

export function useBtwForwardToMain(parentSessionId: string, fallbackDirectory: string): BtwForwardController {
    const { t } = useI18n();
    const column = useChatSessionSelection();
    const storedDirectory = useSessionUIStore((state) => (parentSessionId ? state.getDirectoryForSession(parentSessionId) : null));
    const { focusInput } = useChatColumnActions();
    const latest = React.useRef(column);
    latest.current = column;
    const canForward = Boolean(parentSessionId) && column.sessionId === parentSessionId
        && Boolean(column.directory ?? storedDirectory ?? fallbackDirectory);

    const forwardMany = React.useCallback((messages: readonly BtwForwardMessage[]) => {
        const active = latest.current;
        if (!parentSessionId || active.sessionId !== parentSessionId) return false;
        const directory = active.directory ?? useSessionUIStore.getState().getDirectoryForSession(parentSessionId) ?? fallbackDirectory;
        if (!directory) return false;
        if (!addBtwForwardDrafts({ directory, sessionKey: parentSessionId }, messages)) {
            if (messages.length > 0) toast.error(t('inlineComment.toast.noRoom'));
            return false;
        }
        useBtwStore.getState().setPanelState(parentSessionId, { collapsed: true });
        focusInput();
        return true;
    }, [fallbackDirectory, focusInput, parentSessionId, t]);

    const forward = React.useCallback((sideChat: SideChatRole, text: string) => {
        forwardMany([{ role: sideChat, text }]);
    }, [forwardMany]);

    return React.useMemo(() => ({ forward, forwardMany, canForward }), [canForward, forward, forwardMany]);
}
