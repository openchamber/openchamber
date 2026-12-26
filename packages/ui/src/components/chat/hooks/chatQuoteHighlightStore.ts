
import React from 'react';

import type { ChatQuoteAnchor } from '@/lib/chatQuoteAnchor';
import type { InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore';

export type ChatQuoteMark = {
    id: string;
    messageId: string;
    ownerMessageId?: string;
    anchor: ChatQuoteAnchor;
    comment: string;
    number?: number;
    readOnly: boolean;
    tone?: 'question';
    draftTarget?: InlineCommentDraftTarget;
    updateComment?: (text: string) => boolean;
    remove?: () => void;
};

export interface ChatQuoteHighlightApi {
    publishMarks: (publisher: string, marks: ChatQuoteMark[]) => void;
    focusMark: (markId: string | null) => void;
    reveal: (messageId: string, anchor: ChatQuoteAnchor) => void;
}

type Listener = () => void;

export interface ChatQuoteHighlightStore extends ChatQuoteHighlightApi {
    subscribe: (listener: Listener) => () => void;
    getMarks: () => ChatQuoteMark[];
    getChipFocus: () => string | null;
    setRevealHandler: (handler: ChatQuoteHighlightApi['reveal'] | null) => void;
}

const sameAnchor = (left: ChatQuoteAnchor, right: ChatQuoteAnchor): boolean => {
    if (left.text !== right.text || left.prefix !== right.prefix || left.suffix !== right.suffix || left.start !== right.start) {
        return false;
    }
    if (left.page === undefined || right.page === undefined) return left.page === right.page;
    return left.page.partId === right.page.partId && left.page.kind === right.page.kind;
};

const sameMark = (left: ChatQuoteMark, right: ChatQuoteMark): boolean => (
    left.id === right.id
    && left.messageId === right.messageId
    && left.ownerMessageId === right.ownerMessageId
    && left.comment === right.comment
    && left.number === right.number
    && left.readOnly === right.readOnly
    && left.tone === right.tone
    && left.draftTarget === right.draftTarget
    && left.updateComment === right.updateComment
    && left.remove === right.remove
    && sameAnchor(left.anchor, right.anchor)
);

function createChatQuoteHighlightStore(): ChatQuoteHighlightStore {
    const marksByPublisher = new Map<string, ChatQuoteMark[]>();
    let marks: ChatQuoteMark[] = [];
    let chipFocus: string | null = null;
    let revealHandler: ChatQuoteHighlightApi['reveal'] | null = null;
    const listeners = new Set<Listener>();
    const emit = () => {
        for (const listener of listeners) listener();
    };

    return {
        publishMarks(publisher, next) {
            if (next.length === 0) {
                if (!marksByPublisher.delete(publisher)) return;
            } else {
                const previous = marksByPublisher.get(publisher);
                if (previous && previous.length === next.length
                    && previous.every((mark, index) => {
                        const candidate = next[index];
                        return candidate !== undefined && sameMark(mark, candidate);
                    })) {
                    return;
                }
                marksByPublisher.set(publisher, next);
            }
            marks = [...marksByPublisher.values()].flat();
            emit();
        },
        focusMark(markId) {
            if (chipFocus === markId) return;
            chipFocus = markId;
            emit();
        },
        reveal(messageId, anchor) {
            revealHandler?.(messageId, anchor);
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
        getMarks: () => marks,
        getChipFocus: () => chipFocus,
        setRevealHandler(handler) {
            revealHandler = handler;
        },
    };
}

export function useChatQuoteHighlightStore(): ChatQuoteHighlightStore {
    const [store] = React.useState(createChatQuoteHighlightStore);
    return store;
}

export const ChatQuoteHighlightContext = React.createContext<ChatQuoteHighlightApi | null>(null);

export const useChatQuoteHighlightApi = (): ChatQuoteHighlightApi | null => React.useContext(ChatQuoteHighlightContext);
