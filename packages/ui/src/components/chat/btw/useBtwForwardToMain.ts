import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { SideChatRole } from '@/lib/messages/contextParts';
import { useInlineCommentDraftStore, type InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';
import { useBtwStore } from '@/stores/useBtwStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useChatColumnActions, useChatSessionSelection } from '../chatColumnSession';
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

export function useBtwForwardToMain(parentSessionId: string, fallbackDirectory: string): BtwForwardToMain {
    const { t } = useI18n();
    const column = useChatSessionSelection();
    const { focusInput } = useChatColumnActions();
    const latest = React.useRef(column);
    latest.current = column;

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

    return React.useMemo(() => ({ forward }), [forward]);
}
