import React from 'react';

import { usePublishedChatQuoteMarks } from '@/hooks/usePublishedChatQuoteMarks';
import { legacyChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import { readContextPart } from '@/lib/messages/contextParts';
import { ChatColumnSessionContext } from '../chatColumnSession';
import { useChatQuoteHighlightApi, type ChatQuoteMark } from '../hooks/chatQuoteHighlightStore';
import type { ChatMessageEntry } from '../lib/turns/types';
import type { RenderEntry } from './types';

const marksByPrompt = new WeakMap<ChatMessageEntry, ChatQuoteMark[]>();

const marksOf = (entry: RenderEntry): ChatQuoteMark[] => {
    const prompt = entry.kind === 'turn' ? entry.turn.userMessage : entry.message;
    const known = marksByPrompt.get(prompt);
    if (known) return known;
    const marks = prompt.parts.flatMap((part): ChatQuoteMark[] => {
        const payload = readContextPart(part);
        if (payload?.kind !== 'chat-quote' || !payload.messageId) return [];
        return [{
            id: `sent:${prompt.info.id}:${part.id}`,
            messageId: payload.messageId,
            ownerMessageId: prompt.info.id,
            anchor: payload.anchor ?? legacyChatQuoteAnchor(payload.quote),
            comment: payload.text,
            readOnly: true,
        }];
    });
    marksByPrompt.set(prompt, marks);
    return marks;
};

export const useSentQuoteMarks = (sessionKey: string, history: readonly RenderEntry[], waiting: readonly RenderEntry[], live: RenderEntry | undefined): void => {
    const columnHighlights = useChatQuoteHighlightApi();
    const column = React.useContext(ChatColumnSessionContext);
    const highlights = column?.sessionId === sessionKey ? columnHighlights : null;
    const historyMarks = React.useMemo(() => history.flatMap(marksOf), [history]);
    const waitingMarks = React.useMemo(() => waiting.flatMap(marksOf), [waiting]);
    const liveMarks = live && marksOf(live);
    const marks = React.useMemo(() => [...historyMarks, ...(liveMarks ?? []), ...waitingMarks], [historyMarks, liveMarks, waitingMarks]);
    usePublishedChatQuoteMarks(highlights, marks);
};
