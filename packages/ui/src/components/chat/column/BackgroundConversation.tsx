import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { cn } from '@/lib/utils';
import { useConversationSpeech, useConversationSession, useVoiceDirectory } from '@/hooks/useConversation';
import { useI18n } from '@/lib/i18n';
import type { Conversation } from '@/lib/voice/conversation';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionSelector } from '@/sync/sync-context';
import type { Session } from '@/lib/opencode/model';
import { ConversationContext } from '@/components/dictation/ConversationContext';
import { useChatColumnActions } from '../chatColumnSession';
import { useChatColumnScope } from './useChatColumnScope';
import { useColumnMessages } from './useColumnMessages';
import { useColumnSessionActivity } from './useColumnSessionActivity';
import { useSessionPromptReadOnly } from './useColumnPromptReadOnly';

const titleOf = (session?: Session) => session?.title;

export function BackgroundConversation({ conversation, sessionId }: { conversation: Conversation; sessionId: string }) {
    const directory = useVoiceDirectory(conversation, sessionId);
    const { effectiveSessionDirectory, currentSessionKey, sync } = useChatColumnScope({
        pinned: true, currentSessionId: sessionId, currentSessionDirectory: directory,
    });
    const scope = { currentSessionId: sessionId, effectiveSessionDirectory };
    const messages = useColumnMessages({ ...scope, currentSessionKey, active: true });
    const { sessionIsWorking } = useColumnSessionActivity({
        ...scope, active: true, sessionMessages: messages.allMessages, sync,
    });
    const { promptReadOnly } = useSessionPromptReadOnly({ ...scope, readOnly: false });
    useConversationSession(conversation, sessionId, sessionIsWorking, promptReadOnly);
    const ready = messages.hasRenderableSessionSnapshot && messages.sessionMessageLoadState.status === 'ready';
    useConversationSpeech(conversation, messages.sessionMessages, ready, messages.projection !== null,
        messages.streamingMessageId, effectiveSessionDirectory, messages.published);
    return null;
}

export function VoiceDestination({ conversation, sessionId, fallback = false, isMobile = false }: {
    conversation: Conversation; sessionId: string; fallback?: boolean; isMobile?: boolean;
}) {
    const voice = React.useContext(ConversationContext);
    const { t } = useI18n();
    const { openSession } = useChatColumnActions();
    const { directory } = conversation.target;
    const live = useSessionSelector(sessionId, directory ?? undefined, titleOf);
    const listed = useGlobalSessionsStore(state => state.entityById.get(sessionId)?.title);
    const title = live || listed || t('sessions.sidebar.session.untitled');
    const height = isMobile || fallback ? 'min-h-10' : 'min-h-7';
    return (
        <div className={cn('flex min-w-0 shrink-0 items-center gap-3 typography-ui-label',
            fallback && 'chat-input-column w-full')}>
            <button type="button" title={title} aria-label={`${t('chat.fileOpenRequest.toast.openSession')}: ${title}`}
                className={cn('me-auto flex min-w-0 items-center gap-1 text-start hover:underline focus-visible:underline underline-offset-4', height)}
                onClick={() => openSession(sessionId, directory)}>
                <span className="shrink-0 text-muted-foreground">{t('chat.workStatus.section.session')}:</span>
                <bdi dir="auto" className="truncate font-medium text-[var(--primary-text)]">{title}</bdi>
            </button>
            {voice.allowed && (
                <button type="button" className={cn('flex shrink-0 items-center gap-1.5 text-primary hover:underline disabled:opacity-50', height)}
                    disabled={!conversation.canSwitch()} onClick={() => voice.start(undefined, true)}>
                    <Icon name="arrow-left-right" className="size-4 shrink-0" aria-hidden="true" />
                    {t('voice.chat.switchHere')}
                </button>
            )}
            {fallback && (
                <button type="button" className="min-h-10 shrink-0 text-[var(--status-error-text)]" onClick={conversation.finish}>
                    {t('voice.chat.end')}
                </button>
            )}
        </div>
    );
}
