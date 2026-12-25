import React from 'react';
import { useSessionAssistState } from '@/hooks/useSessionAssist';
import { findChatQuoteRoots, legacyChatQuoteAnchor, resolveChatQuoteRanges } from '@/lib/chatQuoteAnchor';
import { paint, QUESTION_HIGHLIGHT, type PaintOwner } from '../message/quoteHighlightPaint';
import { useShownSession } from './useShownSession';

export function EarlyQuestionHighlight({ boxRef, caughtUp }: { boxRef: React.RefObject<HTMLElement | null>; caughtUp: boolean }) {
    const { session } = useShownSession();
    const { question } = useSessionAssistState(session.sessionId ?? '', session.directory || undefined);
    const [owner] = React.useState((): PaintOwner => ({ layer: 'early' }));
    const messageId = question?.messageId;
    const quote = question?.quote;
    React.useLayoutEffect(() => {
        const box = boxRef.current;
        if (!box || !messageId || !quote) return;
        paint(QUESTION_HIGHLIGHT, owner, resolveChatQuoteRanges(findChatQuoteRoots(box, messageId), legacyChatQuoteAnchor(quote)) ?? []);
        return () => paint(QUESTION_HIGHLIGHT, owner, []);
    }, [boxRef, caughtUp, messageId, owner, quote]);
    return null;
}
