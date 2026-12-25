import type { TimelineListHandle } from './timelineListHandle';
import type { MessageListHandle } from '../../timeline/types';
import { pinEndAtRest } from './followScroll';
import { unreadStartTarget } from './messageViewportAnchor';
import { readSessionScrollPosition } from './sessionScrollMemory';

const PLACE_PASSES = 4;
const ALIGN_STEPS = 3;

const place = (sessionKey: string, node: HTMLElement, list: TimelineListHandle, handle: MessageListHandle): 'end' | 'row' => {
    const footer = node.querySelector<HTMLElement>('[data-list-row="footer"]');
    const anchor = unreadStartTarget(handle.unreadReplyStart?.(), list.getState(), node, footer?.offsetHeight ?? 0)?.anchor
        ?? readSessionScrollPosition(sessionKey);
    if (!anchor) {
        pinEndAtRest(node);
        return 'end';
    }
    for (let step = 0; step < ALIGN_STEPS; step += 1) if (handle.alignViewportAnchor(anchor) !== 'moved') break;
    return 'row';
};

export const placeOnEntry = (sessionKey: string, list: TimelineListHandle, handle: MessageListHandle): 'end' | 'row' | null => {
    const node = list.getScrollableNode();
    let stands: 'end' | 'row' | null = null;
    if (!node) return stands;
    for (let pass = 0; pass < PLACE_PASSES; pass += 1) {
        stands = place(sessionKey, node, list, handle);
        if (!list.buildInView?.()) break;
    }
    return stands;
};
