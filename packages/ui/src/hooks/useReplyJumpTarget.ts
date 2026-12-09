import React from 'react';

import type { MessageListHandle } from '@/components/chat/timeline/types';
import { onNextFrame } from '@/lib/timing/onNextFrame';

interface ReplyJumpTargetOptions {
    scrollNode: HTMLElement | null;
    messageListRef: React.RefObject<MessageListHandle | null>;
    enabled: boolean;
    rearmKey: unknown;
}

export const useReplyJumpTarget = ({
    scrollNode,
    messageListRef,
    enabled,
    rearmKey,
}: ReplyJumpTargetOptions) => {
    const [replyJumpTargetId, setReplyJumpTargetId] = React.useState<string | null>(null);
    const scheduleRef = React.useRef<(() => void) | null>(null);
    React.useEffect(() => {
        if (!scrollNode || !enabled) {
            return;
        }
        let cancelFrame: (() => void) | null = null;
        const schedule = () => {
            if (cancelFrame) return;
            cancelFrame = onNextFrame(() => {
                cancelFrame = null;
                const target = messageListRef.current?.findPreviousReplyStart() ?? null;
                setReplyJumpTargetId((current) => (current === target ? current : target));
            });
        };
        scheduleRef.current = schedule;
        schedule();
        scrollNode.addEventListener('scroll', schedule, { passive: true });
        const resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(scrollNode);
        return () => {
            cancelFrame?.();
            cancelFrame = null;
            scrollNode.removeEventListener('scroll', schedule);
            resizeObserver.disconnect();
            if (scheduleRef.current === schedule) scheduleRef.current = null;
        };
    }, [enabled, messageListRef, rearmKey, scrollNode]);
    const scheduleRemeasure = React.useCallback(() => {
        scheduleRef.current?.();
    }, []);
    return { replyJumpTargetId: enabled && scrollNode ? replyJumpTargetId : null, scheduleRemeasure };
};
