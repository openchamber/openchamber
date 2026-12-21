import type { MessageFocusRequest } from '@/lib/router/messageFocus';

export interface MessageViewportAnchor {
    readonly messageId: string;
    readonly offsetTop: number;
    readonly slice?: string;
    readonly rowKey?: string;
}

export type ViewportAnchorAlignment = 'missing' | 'moved' | 'aligned';

export type PositionTarget =
    | { readonly kind: 'remembered'; readonly anchor: MessageViewportAnchor }
    | { readonly kind: 'unread'; readonly anchor: MessageViewportAnchor }
    | { readonly kind: 'link'; readonly anchor: MessageViewportAnchor; readonly request: MessageFocusRequest };

export const ANCHOR_HOLD_STABLE_FRAMES = 30;
export const ANCHOR_HOLD_MAX_FRAMES = 180;
const MESSAGE_LINK_GAP_PX = 12;
const MESSAGE_LINK_HIGHLIGHT_MS = 1200;

export const messageLinkOffsetTop = (node: HTMLElement): number => {
    const fade = Number.parseFloat(getComputedStyle(node).getPropertyValue('--scroll-shadow-size'));
    return (Number.isFinite(fade) ? fade : 0) + MESSAGE_LINK_GAP_PX;
};

export const messageFocusTarget = (request: MessageFocusRequest, node: HTMLElement): PositionTarget | null => (
    request.messageId === null
        ? null
        : { kind: 'link', request, anchor: { messageId: request.messageId, offsetTop: messageLinkOffsetTop(node) } }
);

type ListPositions = {
    readonly data: readonly unknown[];
    readonly scrollLength: number;
    readonly positionAtIndex: (index: number) => number | undefined;
    readonly sizeAtIndex: (index: number) => number | undefined;
};

export const unreadStartTarget = (
    start: { readonly anchor: Omit<MessageViewportAnchor, 'offsetTop'>; readonly index: number } | null | undefined,
    list: ListPositions | undefined,
    node: HTMLElement,
    footerSize: number,
): PositionTarget | null => {
    if (!start || !list) return null;
    const last = list.data.length - 1;
    const top = list.positionAtIndex(start.index);
    const lastTop = list.positionAtIndex(last);
    const lastSize = list.sizeAtIndex(last);
    if (top === undefined || lastTop === undefined || lastSize === undefined) return null;
    if (lastTop + lastSize - top <= list.scrollLength - footerSize) return null;
    return { kind: 'unread', anchor: { ...start.anchor, offsetTop: messageLinkOffsetTop(node) } };
};

type LateUnread = { readonly key: string; readonly generation: number };

export const takeLateUnreadTarget = (
    ref: { current: LateUnread | null },
    now: { readonly key: string | null; readonly generation: number; readonly running: boolean },
    ...measure: Parameters<typeof unreadStartTarget>
): PositionTarget | null => {
    const late = ref.current;
    if (!late) return null;
    if (late.key !== now.key || late.generation !== now.generation || now.running) {
        ref.current = null;
        return null;
    }
    const target = unreadStartTarget(...measure);
    if (target) ref.current = null;
    return target;
};

export const highlightLinkedMessage = (node: HTMLElement, messageId: string): void => {
    const element = node.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`);
    if (!element) return;
    element.setAttribute('data-message-link-target', '');
    window.setTimeout(() => element.removeAttribute('data-message-link-target'), MESSAGE_LINK_HIGHLIGHT_MS);
};

const isInsideStuckSticky = (node: HTMLElement, container: HTMLElement, containerTop: number): boolean => {
    const view = node.ownerDocument.defaultView;
    if (!view) return false;

    let current: HTMLElement | null = node;
    while (current && current !== container) {
        const computed = view.getComputedStyle(current);
        if (computed.position === 'sticky' && current.getBoundingClientRect().top <= containerTop + 1) {
            return true;
        }
        current = current.parentElement;
    }

    return false;
};

type Candidate = { node: HTMLElement; top: number };

type TopmostCandidates = { best: Candidate | null; fallback: Candidate | null };

const pickTopmost = (nodes: Iterable<HTMLElement>, container: HTMLElement, containerTop: number): TopmostCandidates => {
    let best: Candidate | null = null;
    let fallback: Candidate | null = null;

    for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        if (rect.bottom <= containerTop + 1) continue;
        if (!fallback || rect.top < fallback.top) fallback = { node, top: rect.top };
        if (best && rect.top >= best.top) continue;
        if (rect.top <= containerTop + 1 && isInsideStuckSticky(node, container, containerTop)) continue;
        best = { node, top: rect.top };
    }

    return { best, fallback };
};

const messageAnchor = (chosen: Candidate, containerTop: number): MessageViewportAnchor | null => {
    const messageId = chosen.node.dataset.messageId;
    if (!messageId) return null;
    const offsetTop = chosen.top - containerTop;
    const slice = chosen.node.dataset.messageSlice;
    return slice ? { messageId, offsetTop, slice } : { messageId, offsetTop };
};

export const captureMessageViewportAnchor = (container: HTMLElement): MessageViewportAnchor | null => {
    const { top: containerTop, bottom: containerBottom } = container.getBoundingClientRect();
    const message = pickTopmost(container.querySelectorAll<HTMLElement>('[data-message-id]'), container, containerTop);
    if (message.best && message.best.top < containerBottom) return messageAnchor(message.best, containerTop);

    const chosen = message.best ?? message.fallback;
    return chosen ? messageAnchor(chosen, containerTop) : null;
};
