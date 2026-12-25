import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import type { MessageListHandle } from '../../timeline/types';
import { pinEndAtRest } from './followScroll';
import { unreadStartTarget } from './messageViewportAnchor';
import { readSessionScrollPosition } from './sessionScrollMemory';

const ALIGN_STEPS = 3;

export const placeOnEntry = (sessionKey: string, list: TimelineListHandle, handle: MessageListHandle): void => {
    // SAFETY: the transcript list scrolls a div (MessageList).
    const node = list.getScrollableNode() as HTMLElement | null;
    if (!node) return;
    const footer = node.querySelector<HTMLElement>('[data-list-row="footer"]');
    const anchor = unreadStartTarget(handle.unreadReplyStart?.(), list.getState(), node, footer?.offsetHeight ?? 0)?.anchor
        ?? readSessionScrollPosition(sessionKey);
    if (!anchor) {
        pinEndAtRest(node);
        return;
    }
    for (let step = 0; step < ALIGN_STEPS; step += 1) if (handle.alignViewportAnchor(anchor) !== 'moved') return;
};
