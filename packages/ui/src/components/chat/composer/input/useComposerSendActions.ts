import type { useComposerSessionScope } from './useComposerSessionScope';
import type { useComposerSessionLifecycle } from './useComposerSessionLifecycle';
import type { useComposerSendAvailability } from './useComposerSendAvailability';
import type { useComposerQueueState } from './useComposerQueueState';
import type { useComposerQueueActions } from './useComposerQueueActions';
import type { useComposerInlineContext } from './useComposerInlineContext';
import type { useComposerEditorState } from './useComposerEditorState';
import type { useComposerDraftText } from './useComposerDraftText';
import type { ComposerSendHandlers } from './composerSendHandlers';
import React from 'react';
import { isChatActionUnavailable } from '@/components/connection/connectionRecovery';
import type { ResolvedStarter } from '../../useDraftStarters';
import type { useComposerLanguage } from './useComposerLanguage';
import { useComposerTextValue } from '../state/composerText';
import { planLocalSlashCommand } from '../submit/slashCommands';
import { routeGuestSlashCommand } from '../submit/guestCommands';

type Dependencies = {
    inlineContext: Pick<ReturnType<typeof useComposerInlineContext>, 'isMobileCommentOpen' | 'hasDrafts'>;
    language: Pick<ReturnType<typeof useComposerLanguage>, 'guestCommands'>;
    sendAvailability: Pick<ReturnType<typeof useComposerSendAvailability>, 'pendingFirstSend' | 'getCurrentInputSnapshot' | 'isPageWaiting'>;
    sendHandlers: Pick<ComposerSendHandlers, 'handleSubmitRef'>;
    sessionScope: Pick<ReturnType<typeof useComposerSessionScope>, 'isBtwActive' | 'inputMode' | 'currentSessionId'>;
    sessionLifecycle: Pick<ReturnType<typeof useComposerSessionLifecycle>, 'currentSessionPhase' | 'autoReviewRunning'>;
    queueState: Pick<ReturnType<typeof useComposerQueueState>, 'followUpBehavior'>;
    queueActions: Pick<ReturnType<typeof useComposerQueueActions>, 'handleQueueMessage'>;
    editorState: Pick<ReturnType<typeof useComposerEditorState>, 'composerRef'>;
    draftText: Pick<ReturnType<typeof useComposerDraftText>, 'composerText' | 'setMessage'>;
};

export function useComposerSendActions({
    inlineContext, sendAvailability, sendHandlers, sessionScope, sessionLifecycle, queueState,
    queueActions, editorState, draftText, language,
}: Dependencies) {
    const { isMobileCommentOpen } = inlineContext;
    const { pendingFirstSend, getCurrentInputSnapshot, isPageWaiting } = sendAvailability;
    const { handleSubmitRef } = sendHandlers;
    const { isBtwActive, inputMode, currentSessionId } = sessionScope;
    const { currentSessionPhase, autoReviewRunning } = sessionLifecycle;
    const { followUpBehavior } = queueState;
    const { handleQueueMessage } = queueActions;
    const { composerRef } = editorState;
    const { composerText, setMessage } = draftText;
    const localCommand = useComposerTextValue(composerText, (text) => Boolean(
        planLocalSlashCommand(text, inputMode, inlineContext.hasDrafts, Boolean(currentSessionId))
        || routeGuestSlashCommand(text, inputMode, language.guestCommands),
    ));

    const handlePrimaryAction = React.useCallback(() => {
        if (isChatActionUnavailable() || isMobileCommentOpen()) return;
        if (pendingFirstSend) return;
        const inputSnapshot = getCurrentInputSnapshot();
        const canQueue = !isBtwActive && !isPageWaiting && inputMode === 'normal' && inputSnapshot.hasContent && currentSessionId && (currentSessionPhase !== 'idle' || autoReviewRunning);
        if (followUpBehavior === 'queue' && canQueue) {
            void handleQueueMessage();
        } else if (followUpBehavior === 'steer' && canQueue) {
            void handleSubmitRef.current({ delivery: 'steer' });
        } else {
            void handleSubmitRef.current();
        }
    }, [inputMode, getCurrentInputSnapshot, currentSessionId, currentSessionPhase, autoReviewRunning, followUpBehavior, handleQueueMessage, isBtwActive, isPageWaiting, isMobileCommentOpen, pendingFirstSend, handleSubmitRef]);

    const submitPresetPrompt = React.useCallback((text: string, type: 'command' | 'skill') => {
        const draft = composerRef.current?.getValue() ?? composerText.get();
        if (isChatActionUnavailable()) {
            setMessage(draft ? `${text}${type === 'command' ? ' ' : '\n'}${draft}` : text);
            return;
        }
        const presetText = draft.trim() ? `${text}${type === 'command' ? ' ' : '\n'}${draft.trim()}` : text;
        void handleSubmitRef.current({ presetText });
    }, [composerText, composerRef, handleSubmitRef, setMessage]);

    const handlePresetChipSubmit = React.useCallback((starter: ResolvedStarter) => {
        submitPresetPrompt(starter.submitText, starter.ref.type);
    }, [submitPresetPrompt]);

    return {
        submitPresetPrompt, handlePrimaryAction, handlePresetChipSubmit, localCommand,
    };
}
