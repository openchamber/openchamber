import React from 'react';
import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';

import { isReasoningRevealTarget } from '../search/reasoningReveal';
import {
    captureMessageViewportAnchor,
    type MessageViewportAnchor,
    type ViewportAnchorAlignment,
} from '../lib/scroll/messageViewportAnchor';
import { MESSAGE_JUMP_GAP_PX, REPLY_START_GAP_PX } from '../lib/scroll/scrollGaps';
import { findReplyStartRows, type ReplyStartRow } from '../lib/turns/replyStarts';
import { findReplyProseElement } from '../message/replyProse';
import type { MessageListHandle, RenderRow } from './types';
import type { UnreadReplyRow } from '../lib/turns/unreadReply';
import type { useTimelineRowIndexes } from './useTimelineRowIndexes';
import { useNavigationSettle } from './useNavigationSettle';

export const useMessageListHandle = (
    ref: React.ForwardedRef<MessageListHandle>,
    {
        sessionKey,
        listRef,
        rows,
        indexes,
        expandTurnActivity,
        unreadReply,
    }: {
        sessionKey: string;
        listRef: React.RefObject<TimelineListHandle | null>;
        rows: readonly RenderRow[];
        indexes: ReturnType<typeof useTimelineRowIndexes>;
        expandTurnActivity: (turnId: string) => boolean;
        unreadReply: UnreadReplyRow | null;
    },
) => {
    const { messageIndexMap, turnIndexMap, rowIndexByKey, foldKeysByMessageId, turnByAssistantMessageId } = indexes;

    const resolveScrollContainer = React.useCallback((): HTMLElement | null => {
        return listRef.current?.getScrollableNode() ?? null;
    }, [listRef]);

    const anchorRowIndex = React.useCallback((anchor: MessageViewportAnchor): number | undefined => {
        return (anchor.rowKey === undefined ? undefined : rowIndexByKey.get(anchor.rowKey))
            ?? (anchor.slice ? rowIndexByKey.get(`step:${anchor.messageId}:${anchor.slice}`) : undefined)
            ?? messageIndexMap.get(anchor.messageId);
    }, [messageIndexMap, rowIndexByKey]);

    const revealFoldedMessage = React.useCallback((messageId: string): boolean => {
        const keys = [...(foldKeysByMessageId.get(messageId) ?? [])];
        const turnId = isReasoningRevealTarget(messageId) ? turnByAssistantMessageId.get(messageId) : undefined;
        if (turnId && !keys.includes(turnId)) keys.push(turnId);
        let revealed = false;
        for (const key of keys) revealed = expandTurnActivity(key) || revealed;
        return revealed;
    }, [foldKeysByMessageId, expandTurnActivity, turnByAssistantMessageId]);

    const findMessageElement = React.useCallback((messageId: string): HTMLElement | null => {
        const container = resolveScrollContainer();
        if (!container) {
            return null;
        }
        if (isReasoningRevealTarget(messageId)) {
            const reasoning = container.querySelector<HTMLElement>(`[data-reasoning-message-id="${messageId}"]:has(> [aria-expanded])`);
            if (reasoning) return reasoning;
        }
        return container.querySelector(`[data-message-id="${messageId}"]:not([data-message-slice])`)
            ?? container.querySelector(`[data-folded-message-id="${messageId}"]`);
    }, [resolveScrollContainer]);

    const findAnchorElement = React.useCallback((anchor: MessageViewportAnchor): HTMLElement | null => {
        const row = anchor.rowKey === undefined ? null : resolveScrollContainer()?.querySelector<HTMLElement>(`[data-list-row="${CSS.escape(anchor.rowKey)}"]`);
        if (row) return row;
        return anchor.slice && rowIndexByKey.has(`step:${anchor.messageId}:${anchor.slice}`)
            ? resolveScrollContainer()?.querySelector<HTMLElement>(`[data-message-id="${anchor.messageId}"][data-message-slice="${anchor.slice}"]`) ?? null
            : findMessageElement(anchor.messageId);
    }, [findMessageElement, resolveScrollContainer, rowIndexByKey]);

    const scrollHistoryIndexIntoView = React.useCallback((index: number) => {
        if (index < 0 || index >= rows.length) {
            return false;
        }

        const list = listRef.current;
        if (!list) {
            return false;
        }

        void list.scrollToIndex({ index, animated: false, viewPosition: 0 });
        return true;
    }, [listRef, rows.length]);

    const { cancelNavigationRef, settleNavigationTarget } = useNavigationSettle(sessionKey, resolveScrollContainer, listRef);

    const replyStarts = React.useMemo(() => findReplyStartRows(rows), [rows]);

    const rowNode = React.useCallback((key: string): HTMLElement | null => {
        const list = listRef.current;
        if (list?.nodeForKey) return list.nodeForKey(key);
        return list?.getScrollableNode()?.querySelector<HTMLElement>(`[data-list-row="${CSS.escape(key)}"]`) ?? null;
    }, [listRef]);

    const replyStartInset = React.useCallback((start: ReplyStartRow): number => {
        const header = start.headKey ? rowNode(start.headKey)?.querySelector<HTMLElement>('[data-turn-sticky-header]') : null;
        const height = header?.getBoundingClientRect().height ?? 0;
        return height > 0 ? height + REPLY_START_GAP_PX : MESSAGE_JUMP_GAP_PX;
    }, [rowNode]);

    const scrollMessageElementIntoView = React.useCallback((messageId: string, behavior: ScrollBehavior = 'auto') => {
        const container = resolveScrollContainer();
        if (!container) {
            return false;
        }
        const messageElement = findMessageElement(messageId);
        if (!messageElement) {
            return false;
        }

        const containerRect = container.getBoundingClientRect();
        const messageRect = messageElement.getBoundingClientRect();
        const top = messageRect.top - containerRect.top + container.scrollTop - MESSAGE_JUMP_GAP_PX;
        container.scrollTo({ top, behavior });
        return true;
    }, [findMessageElement, resolveScrollContainer]);

    const alignViewportAnchor = React.useCallback((anchor: MessageViewportAnchor): ViewportAnchorAlignment => {
        const index = anchorRowIndex(anchor);
        const container = resolveScrollContainer();
        if (index === undefined || !container) {
            return 'missing';
        }
        if (anchor.rowKey === undefined && revealFoldedMessage(anchor.messageId)) {
            scrollHistoryIndexIntoView(index);
            return 'moved';
        }

        const element = findAnchorElement(anchor);
        if (!element) {
            return scrollHistoryIndexIntoView(index) ? 'moved' : 'missing';
        }
        const delta = element.getBoundingClientRect().top
            - container.getBoundingClientRect().top
            - anchor.offsetTop;
        if (Math.abs(delta) <= 0.5) {
            return 'aligned';
        }
        const before = container.scrollTop;
        container.scrollTop += delta;
        return Math.abs(container.scrollTop - before) < 0.5 ? 'aligned' : 'moved';
    }, [anchorRowIndex, findAnchorElement, resolveScrollContainer, revealFoldedMessage, scrollHistoryIndexIntoView]);

    React.useLayoutEffect(() => {
        if (!ref) {
            return;
        }

        const handle: MessageListHandle = {
            scrollToTurnId: (turnId: string, options?: { behavior?: ScrollBehavior }) => {
                cancelNavigationRef.current?.();
                const behavior = options?.behavior ?? 'auto';
                const index = turnIndexMap.get(turnId);
                if (index === undefined) {
                    return false;
                }

                const container = resolveScrollContainer();
                if (!container) {
                    return false;
                }
                revealFoldedMessage(turnId);
                const findTurnElement = () => container.querySelector<HTMLElement>(`[data-turn-id="${turnId}"]`);
                const turnElement = findTurnElement();
                if (turnElement) {
                    turnElement.scrollIntoView({ behavior, block: 'start' });
                    if (behavior !== 'smooth') settleNavigationTarget(findTurnElement, () => 0);
                    return true;
                }

                if (!scrollHistoryIndexIntoView(index)) {
                    return false;
                }
                if (behavior !== 'smooth') settleNavigationTarget(findTurnElement, () => 0);
                return true;
            },

            scrollToMessageId: (messageId: string, options?: { behavior?: ScrollBehavior }) => {
                cancelNavigationRef.current?.();
                const behavior = options?.behavior ?? 'auto';
                const index = messageIndexMap.get(messageId);
                if (index === undefined) {
                    return false;
                }

                revealFoldedMessage(messageId);
                const didScroll = scrollMessageElementIntoView(messageId, behavior)
                    || scrollHistoryIndexIntoView(index);
                if (didScroll && behavior !== 'smooth') {
                    settleNavigationTarget(() => findMessageElement(messageId), () => MESSAGE_JUMP_GAP_PX);
                }
                return didScroll;
            },

            findPreviousReplyStart: () => {
                const container = resolveScrollContainer();
                if (!container || replyStarts.length === 0) return null;
                const containerRect = container.getBoundingClientRect();
                const rowTop = (start: ReplyStartRow) => rowNode(start.rowKey)?.getBoundingClientRect().top;
                let low = 0;
                let high = replyStarts.length - 1;
                let last = -1;
                while (low <= high) {
                    const middle = (low + high) >> 1;
                    const top = rowTop(replyStarts[middle]);
                    if (top !== undefined && top < containerRect.bottom) {
                        last = middle;
                        low = middle + 1;
                    } else {
                        high = middle - 1;
                    }
                }
                for (let position = last; position >= 0; position -= 1) {
                    const start = replyStarts[position];
                    const node = rowNode(start.rowKey);
                    if (!node) continue;
                    const built = node.parentElement?.hasAttribute('data-row-built') ?? true;
                    const prose = built ? findReplyProseElement(node) : null;
                    if (built && !prose) continue;
                    const top = (prose ?? node).getBoundingClientRect().top;
                    if (top - containerRect.top < replyStartInset(start) - 1) return start.messageId;
                }
                return null;
            },

            scrollToReplyStart: (messageId: string) => {
                cancelNavigationRef.current?.();
                const container = resolveScrollContainer();
                const start = replyStarts.find((candidate) => candidate.messageId === messageId);
                if (!container || !start) return false;
                const findProse = () => {
                    const node = rowNode(start.rowKey);
                    return node ? findReplyProseElement(node) : null;
                };
                const readInset = () => replyStartInset(start);
                let prose = findProse();
                if (!prose) {
                    const index = rowIndexByKey.get(start.rowKey);
                    if (index === undefined || !scrollHistoryIndexIntoView(index)) return false;
                    prose = findProse();
                }
                if (prose) {
                    const top = prose.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - readInset();
                    container.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
                }
                settleNavigationTarget(findProse, readInset, { rearmOnMeasurement: true });
                return true;
            },

            holdViewportAnchor: (anchor) => {
                settleNavigationTarget(() => findAnchorElement(anchor), () => anchor.offsetTop);
            },

            isHistoryVirtualized: () => true,

            captureViewportAnchor: () => {
                const container = resolveScrollContainer();
                return container ? captureMessageViewportAnchor(container) : null;
            },

            restoreViewportAnchor: (anchor) => alignViewportAnchor(anchor) !== 'missing',

            alignViewportAnchor,

            unreadReplyStart: () => {
                const index = unreadReply ? rowIndexByKey.get(unreadReply.rowKey) : undefined;
                return unreadReply && index !== undefined ? { anchor: unreadReply, index } : null;
            },

            hasMessageRow: (messageId) => messageIndexMap.has(messageId),

            scrollToBottom: () => {
                const list = listRef.current;
                if (list) {
                    void list.scrollToEnd({ animated: false });
                    return;
                }
                const container = resolveScrollContainer();
                if (!container) return;
                container.scrollTop = container.scrollHeight + 4096;
            },
        };

        if (typeof ref === 'function') {
            ref(handle);
            return () => {
                ref(null);
            };
        }

        const objectRef = ref;
        objectRef.current = handle;
        return () => {
            if (objectRef.current === handle) objectRef.current = null;
        };
    }, [alignViewportAnchor, cancelNavigationRef, findAnchorElement, findMessageElement, listRef, messageIndexMap, replyStartInset, replyStarts, resolveScrollContainer, revealFoldedMessage, rowIndexByKey, rowNode, scrollHistoryIndexIntoView, scrollMessageElementIntoView, settleNavigationTarget, turnIndexMap, unreadReply, ref]);
};
