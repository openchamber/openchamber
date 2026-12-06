import type React from 'react';
import type { MessageViewportAnchor, ViewportAnchorAlignment } from '../lib/scroll/messageViewportAnchor';
import type { TimelineEntry } from '../lib/turns/timelineEntries';
import type { TimelineRow as TimelineRowRecord, UnreadReplyRow } from '../lib/turns/timelineRows';

export type RenderEntry = TimelineEntry;
export type RenderRow = TimelineRowRecord;
export type TurnEntry = Extract<RenderEntry, { kind: 'turn' }>;

export type UnreadReplyEntry = UnreadReplyRow & { readonly index: number };

export type ToggleTurnActivity = (key: string, options?: { open?: boolean; deep?: boolean }) => void;

export type RetryOverlay = {
    sessionId: string;
    lastIdleAt: number | null;
    notice?: {
        message: string;
        confirmedAt?: number;
        fallbackTimestamp?: number;
    };
};

export type ListMetrics = { readonly headerSize: number; readonly footerSize: number };

export type TimelineScrollContainerProps = {
    className?: string;
    style?: React.CSSProperties;
    tabIndex?: number;
    onClick?: React.MouseEventHandler<HTMLDivElement>;
    'data-scrollbar'?: string;
    'data-scroll-shadow'?: string;
};

export interface MessageListHandle {
    scrollToTurnId: (turnId: string, options?: { behavior?: ScrollBehavior }) => boolean;
    scrollToMessageId: (messageId: string, options?: { behavior?: ScrollBehavior }) => boolean;
    captureViewportAnchor: () => MessageViewportAnchor | null;
    restoreViewportAnchor: (anchor: MessageViewportAnchor) => boolean;
    alignViewportAnchor: (anchor: MessageViewportAnchor) => ViewportAnchorAlignment;
    entryUnread: () => UnreadReplyEntry | null;
    hasMessageRow: (messageId: string) => boolean;
    holdViewportAnchor: (anchor: { messageId: string; offsetTop: number }) => void;
    isHistoryVirtualized: () => boolean;
    scrollToBottom: () => void;
}
