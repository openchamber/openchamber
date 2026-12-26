import React from 'react';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import type { SideChatRole } from '@/lib/messages/contextParts';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useBtwStore } from '@/stores/useBtwStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useChatColumnActions, useChatSessionSelection } from '../chatColumnSession';
import type { BtwForwardToMain } from './btwForwardContext';

export function useBtwForwardToMain(parentSessionId: string, fallbackDirectory: string): BtwForwardToMain {
    const { t } = useI18n();
    const column = useChatSessionSelection();
    const { focusInput } = useChatColumnActions();
    const latest = React.useRef(column);
    latest.current = column;

    const forward = React.useCallback((sideChat: SideChatRole, text: string) => {
        const active = latest.current;
        if (active.sessionId !== parentSessionId) return;
        const directory = active.directory ?? useSessionUIStore.getState().getDirectoryForSession(parentSessionId) ?? fallbackDirectory;
        if (!directory) return;
        const draftId = useInlineCommentDraftStore.getState().addDraft(
            { directory, sessionKey: parentSessionId },
            { source: 'chat-quote', fileLabel: '', startLine: 0, endLine: 0, code: text, language: '', text: '', sideChat },
        );
        if (!draftId) {
            toast.error(t('inlineComment.toast.noRoom'));
            return;
        }
        useBtwStore.getState().setPanelState(parentSessionId, { collapsed: true });
        focusInput();
    }, [fallbackDirectory, focusInput, parentSessionId, t]);

    return React.useMemo(() => ({ forward }), [forward]);
}
