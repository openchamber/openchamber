import React from 'react';
import { useChatColumnSession } from '@/components/chat/chatColumnSession';
import { useDictationAudioSource } from '@/lib/dictation/use-dictation-audio-source';
import { Conversation, prefersConversation, rememberConversation, type Phase } from '@/lib/voice/conversation';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useDurationTickerNow } from './useDurationTicker';
import type { LatestReply, LatestReplyRecord } from '@/lib/messages/latestReply';
import { flattenAssistantTextParts } from '@/lib/messages/messageText';
import { useSessionPartsForMessages } from '@/sync/sync-context';
import type { UseDictationResult } from './useDictation';

export function useConversation(allowed: boolean) {
    const target = useChatColumnSession();
    const [phase, setPhase] = React.useState<Phase | null>(null);
    const ref = React.useRef<Conversation | null>(null);
    const mic = useDictationAudioSource({
        onFrame: frame => ref.current?.accept(frame),
        onPcmSegment: () => {},
        onError: () => ref.current?.pause(true),
    });
    const running = phase !== null && phase !== 'paused' && phase !== 'failed';
    const now = useDurationTickerNow(running);
    const duration = Math.max(0, Math.floor((now - (ref.current?.startedAt ?? now)) / 1000));
    const start = React.useCallback((takeRecording?: UseDictationResult['takeRecording']) => {
        if (!allowed || !target || ref.current) return;
        if (!target.sessionId && !useSessionUIStore.getState().newSessionDraft.open) return;
        rememberConversation(true);
        const instance = new Conversation({ ...target }, mic, next => {
            if (ref.current !== instance) return;
            if (!next) ref.current = null;
            setPhase(next);
        });
        ref.current = instance;
        instance.start(takeRecording);
    }, [allowed, mic, target]);
    React.useLayoutEffect(() => () => {
        const instance = ref.current;
        ref.current = null;
        instance?.end();
    }, []);
    return { allowed: allowed && Boolean(target), start, phase, duration, running, instance: ref.current, preferred: prefersConversation };
}

export function useConversationSession(conversation: Conversation | null, sessionId: string | null, working: boolean, blocked: boolean) {
    React.useLayoutEffect(() => {
        if (!conversation) return;
        if (conversation.target.sessionId !== sessionId) conversation.end();
        else conversation.activity(working, blocked);
    }, [conversation, sessionId, working, blocked]);
}

export function useConversationReply(conversation: Conversation | null, reply: LatestReply | null, history: LatestReplyRecord[]) {
    React.useEffect(() => {
        if (!conversation || !reply) return;
        for (let i = history.length - 1; i >= 0; i--) {
            const { info } = history[i];
            if (info.role !== 'user') continue;
            conversation.reply(info.id, reply.messageId, reply.text);
            break;
        }
    }, [conversation, reply, history]);
}

export function useConversationPreview(conversation: Conversation | null, id: string | null, directory?: string) {
    const ids = React.useMemo(() => conversation && id ? [id] : [], [conversation, id]);
    const parts = useSessionPartsForMessages(ids, directory);
    React.useEffect(() => {
        if (conversation && id && parts[id]) conversation.prepare(id, flattenAssistantTextParts(parts[id]));
    }, [conversation, id, parts]);
}
