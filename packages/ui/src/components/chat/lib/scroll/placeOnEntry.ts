import type { TimelineListHandle } from './timelineListHandle';
import type { MessageListHandle } from '../../timeline/types';
import { standsInCardGap } from './cardRoomHold';
import { isAtRestEnd, pinEndAtRest } from './followScroll';
import { captureMessageViewportAnchor, unreadStartTarget, type MessageViewportAnchor, type ViewportAnchorAlignment } from './messageViewportAnchor';
import { readSessionScrollPosition } from './sessionScrollMemory';

const PLACE_PASSES = 4;
const ALIGN_STEPS = 3;

type AnchorHandle = Pick<MessageListHandle, 'alignViewportAnchor'>;

type ShownPlace = 'end' | MessageViewportAnchor;

const shownPlaces = new WeakMap<HTMLElement, ShownPlace>();

export const markShownPlace = (node: HTMLElement): void => {
    const shown = isAtRestEnd(node) && !standsInCardGap(node) ? 'end' : captureMessageViewportAnchor(node);
    if (shown) shownPlaces.set(node, shown);
    else shownPlaces.delete(node);
};

export const isShownAtEnd = (node: HTMLElement): boolean => shownPlaces.get(node) === 'end';

export const takeShownPlace = (node: HTMLElement, pageRequested: boolean): ShownPlace | null => {
    const shown = shownPlaces.get(node) ?? null;
    shownPlaces.delete(node);
    return pageRequested ? 'end' : shown;
};

const align = (anchor: MessageViewportAnchor, handle: AnchorHandle): ViewportAnchorAlignment => {
    let result = handle.alignViewportAnchor(anchor);
    for (let step = 1; step < ALIGN_STEPS && result === 'moved'; step += 1) result = handle.alignViewportAnchor(anchor);
    return result;
};

export const alignOnEntry = (anchor: MessageViewportAnchor, list: Pick<TimelineListHandle, 'buildInView'> | null, handle: AnchorHandle | null): ViewportAnchorAlignment => {
    if (!handle) return 'missing';
    let result = align(anchor, handle);
    for (let pass = 1; pass < PLACE_PASSES && result !== 'missing' && list?.buildInView?.(); pass += 1) result = align(anchor, handle);
    return result;
};

const place = (sessionKey: string, node: HTMLElement, list: TimelineListHandle, handle: MessageListHandle): 'end' | 'row' => {
    const footer = node.querySelector<HTMLElement>('[data-list-row="footer"]');
    const anchor = unreadStartTarget(handle.unreadReplyStart?.(), list.getState(), node, footer?.offsetHeight ?? 0)?.anchor
        ?? readSessionScrollPosition(sessionKey);
    if (!anchor) {
        pinEndAtRest(node);
        return 'end';
    }
    align(anchor, handle);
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
