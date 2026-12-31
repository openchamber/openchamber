import React from 'react';
import { useChatColumnSession } from '@/components/chat/chatColumnSession';
import { useDictationAudioSource } from '@/lib/dictation/use-dictation-audio-source';
import { Conversation, prefersConversation, rememberConversation, type Phase } from '@/lib/voice/conversation';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useDurationTickerNow } from './useDurationTicker';
import type { LatestReplyRecord } from '@/lib/messages/latestReply';
import type { VoicePublications } from '@/lib/voice/conversationSpeech';
import { flattenAssistantTextParts } from '@/lib/messages/messageText';
import { useSessionDirectory, useSessionPartsForMessages } from '@/sync/sync-context';
import type { UseDictationResult } from './useDictation';
import { ConversationContext } from '@/components/dictation/ConversationContext';
import { createChatDraftIdentity, type ChatDraftIdentity } from '@/lib/chatDraftPersistence';
import type { ComposerDraftControls } from '@/components/chat/composer/state/useComposerDraft';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';

export function useConversationDraft(identity: ChatDraftIdentity | null, currentSessionId: string | null,
    isBtwActive: boolean, restoreDraft: ComposerDraftControls['restoreDraft']) {
    const { instance } = React.useContext(ConversationContext);
    const { t } = useI18n();
    React.useLayoutEffect(() => {
        if (!instance || !identity || isBtwActive || instance.target.sessionId !== currentSessionId) return;
        instance.saveDraft = text => {
            const { sessionId, directory } = instance.target;
            const target = sessionId && sessionId !== identity.sessionId
                ? createChatDraftIdentity(identity.runtimeKey, directory ?? identity.directory, sessionId)
                : identity;
            restoreDraft(target, text, new Set());
            if (sessionId && sessionId !== useSessionUIStore.getState().currentSessionId) {
                toast.info(t('chat.chatInput.toast.dictationKeptForOriginalSession'));
            }
        };
    }, [instance, identity, currentSessionId, isBtwActive, restoreDraft, t]);
}

export function useConversation(allowed: boolean) {
    const target = useChatColumnSession();
    const [phase, setPhase] = React.useState<Phase | null>(null);
    const [muted, setMuted] = React.useState(false);
    const ref = React.useRef<Conversation | null>(null);
    const mic = useDictationAudioSource({
        onFrame: frame => ref.current?.accept(frame),
        onPcmSegment: () => {},
        onError: () => ref.current?.pause(true),
    });
    const running = phase !== null && phase !== 'paused' && phase !== 'failed' && phase !== 'finishing' && phase !== 'draftFailed';
    const now = useDurationTickerNow(running);
    const duration = Math.max(0, Math.floor((now - (ref.current?.startedAt ?? now)) / 1000));
    const start = React.useCallback((takeRecording?: UseDictationResult['takeRecording'], transfer = false) => {
        const previous = ref.current;
        if (!allowed || !target || (previous && (!transfer || !previous.canSwitch()))) return;
        const ui = useSessionUIStore.getState();
        if (target.sessionId ? target.sessionId !== ui.currentSessionId : !ui.newSessionDraft.open) return;
        previous?.end();
        rememberConversation(true);
        const instance = new Conversation({ ...target }, mic, (next, nextMuted) => {
            if (ref.current !== instance) return;
            if (!next) ref.current = null;
            setPhase(next);
            setMuted(nextMuted);
        });
        ref.current = instance;
        instance.start(takeRecording, transfer && !running, transfer && muted);
    }, [allowed, mic, target, running, muted]);
    React.useLayoutEffect(() => () => {
        const instance = ref.current;
        ref.current = null;
        instance?.end();
    }, []);
    const detached = Boolean(ref.current && ref.current.target.sessionId !== target?.sessionId);
    const available = allowed && Boolean(target);
    const instance = ref.current;
    return React.useMemo(
        () => ({ allowed: available, start, phase, muted, duration, running, instance, detached, preferred: prefersConversation }),
        [available, start, phase, muted, duration, running, instance, detached],
    );
}

export function useVoiceDirectory(conversation: Conversation, sessionId: string) {
    const directory = useSessionDirectory(sessionId) || conversation.target.directory;
    React.useLayoutEffect(() => {
        if (directory) conversation.target.directory = directory;
        else conversation.end();
    }, [conversation, directory]);
    return directory;
}

export function useConversationSession(conversation: Conversation | null, sessionId: string | null, working: boolean, blocked: boolean) {
    React.useLayoutEffect(() => {
        if (!conversation) return;
        if (conversation.target.sessionId === sessionId) conversation.activity(working, blocked);
    }, [conversation, sessionId, working, blocked]);
}

export function useConversationSpeech(conversation: Conversation | null, history: LatestReplyRecord[], ready: boolean,
    chat: boolean, id: string | null, directory?: string, published?: VoicePublications) {
    const ids = React.useMemo(() => conversation && id ? [id] : [], [conversation, id]);
    const parts = useSessionPartsForMessages(ids, directory);
    React.useLayoutEffect(() => {
        if (conversation && ready) conversation.observe(history, chat, published);
    }, [conversation, history, ready, chat, published]);
    React.useEffect(() => {
        const tail = history.at(-1);
        if (!conversation || !ready || !id || !parts[id] || tail?.info.id !== id) return;
        conversation.stream(tail, parts[id]);
        conversation.prepare(id, flattenAssistantTextParts(parts[id]));
    }, [conversation, id, parts, history, ready]);
}
