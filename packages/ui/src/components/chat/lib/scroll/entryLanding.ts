import type React from 'react';

import { onNextFrame } from '@/lib/timing/onNextFrame';
import { peekMessageFocus } from '@/lib/router/messageFocus';
import { isWaitingPageRevealPending } from '@/sync/request-reveal';
import type { TimelineRevealGate } from '@/components/chat/timelineRevealGate';
import type { UnreadReplyEntry } from '@/components/chat/timeline/types';
import { messageFocusTarget, messageLinkOffsetTop, type PositionTarget } from './messageViewportAnchor';
import { readSessionScrollPosition } from './sessionScrollMemory';
import { getRowBottom, type TimelineListMeasurementState, type TimelineScrollMode } from './timelineScrollAnchoring';
import { takeHeldAnchor, type createTurnAnchorMemory } from './turnAnchor';

type ListMeasurements = TimelineListMeasurementState & {
    readonly contentLength: number;
    readonly contentTop: number;
};

type EntryLandingOptions = {
    readonly scrollNode: HTMLDivElement;
    readonly currentSessionKey: string;
    readonly currentSessionId: string | null;
    readonly pinned: boolean;
    readonly scrollRef: React.RefObject<HTMLDivElement | null>;
    readonly handledEntryRef: React.MutableRefObject<{ key: string; node: WeakRef<HTMLDivElement> } | null>;
    readonly restoredEntryKeyRef: React.MutableRefObject<string | null>;
    readonly releaseFollowAtStopRef: React.MutableRefObject<(offerEnd?: boolean) => void>;
    readonly turnAnchorMemory: ReturnType<typeof createTurnAnchorMemory>;
    readonly focusEnd: () => void;
    readonly showPositionTarget: (
        target: PositionTarget,
        node: HTMLElement,
        sessionKey: string,
        gate: TimelineRevealGate | null,
        releaseReveal: (() => void) | null,
    ) => boolean;
    readonly revealGate: TimelineRevealGate | null;
    readonly messageListRef: React.RefObject<{ entryUnread?: () => UnreadReplyEntry | null } | null>;
    readonly listRef: React.RefObject<{ getState: () => ListMeasurements } | null>;
    readonly userOwnsScrollRef: React.MutableRefObject<boolean>;
    readonly modeRef: React.MutableRefObject<TimelineScrollMode>;
};

const unreadReplyOutgrewViewport = (
    state: ListMeasurements | undefined,
    index: number,
): boolean => {
    if (!state) return false;
    const lastIndex = state.data.length - 1;
    const top = state.positionAtIndex(index);
    const bottom = lastIndex >= 0 ? getRowBottom(state, lastIndex) : null;
    if (top === undefined || bottom === null) return false;
    const spaceBelowLastRow = Math.max(0, state.contentLength - (state.contentTop + bottom));
    return bottom - top > Math.max(0, state.scrollLength - spaceBelowLastRow);
};

export const runEntryLanding = ({
    scrollNode,
    currentSessionKey,
    currentSessionId,
    pinned,
    scrollRef,
    handledEntryRef,
    restoredEntryKeyRef,
    releaseFollowAtStopRef,
    turnAnchorMemory,
    focusEnd,
    showPositionTarget,
    revealGate,
    messageListRef,
    listRef,
    userOwnsScrollRef,
    modeRef,
}: EntryLandingOptions): (() => void) | undefined => {
    const releaseReveal = revealGate?.hold() ?? null;
    const rebuilt = handledEntryRef.current?.key === currentSessionKey && handledEntryRef.current.node.deref() !== scrollNode;
    if (scrollRef.current === scrollNode && (handledEntryRef.current?.key !== currentSessionKey || rebuilt)) {
        handledEntryRef.current = { key: currentSessionKey, node: new WeakRef(scrollNode) };
        turnAnchorMemory.restore(currentSessionKey, currentSessionId, scrollNode);
        const linkRequest = peekMessageFocus(currentSessionId, pinned);
        if (linkRequest?.messageId === null) focusEnd();
        const pageRequested = !pinned && isWaitingPageRevealPending(currentSessionId);
        const remembered = pageRequested ? null : readSessionScrollPosition(currentSessionKey);
        const unread = !linkRequest && !pageRequested ? messageListRef.current?.entryUnread?.() ?? null : null;
        const unreadTarget: PositionTarget | null = unread && unreadReplyOutgrewViewport(
            listRef.current?.getState(), unread.index,
        )
            ? { kind: 'unread', anchor: { messageId: unread.messageId, rowKey: unread.rowKey, offsetTop: messageLinkOffsetTop(scrollNode) } }
            : null;
        const target: PositionTarget | null = linkRequest
            ? messageFocusTarget(linkRequest, scrollNode)
            : unreadTarget ?? (remembered ? { kind: 'remembered', anchor: remembered } : null);
        const heldTop = linkRequest || pageRequested || target ? null : takeHeldAnchor(scrollNode);
        if (target && showPositionTarget(target, scrollNode, currentSessionKey, revealGate, releaseReveal)) {
            restoredEntryKeyRef.current = currentSessionKey;
            return () => releaseReveal?.();
        }
        const end = scrollNode.scrollHeight - scrollNode.clientHeight;
        if (heldTop !== null && end - heldTop > 1) {
            scrollNode.scrollTop = Math.max(0, heldTop);
            restoredEntryKeyRef.current = currentSessionKey; releaseFollowAtStopRef.current();
        } else if (rebuilt && !target) scrollNode.scrollTop = end;
    }
    const settle = () => {
        if (!userOwnsScrollRef.current && modeRef.current === 'following-end') {
            const end = scrollNode.scrollHeight - scrollNode.clientHeight;
            if (end - scrollNode.scrollTop > 1) scrollNode.scrollTop = end;
        }
        releaseReveal?.();
    };
    const cancelFrame = onNextFrame(settle);
    return () => {
        cancelFrame();
        releaseReveal?.();
    };
};
