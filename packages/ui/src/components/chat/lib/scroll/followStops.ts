import { REPLY_START_GAP_PX } from './scrollGaps';

interface FollowStop {
    readonly element: HTMLElement;
    readonly limit: number;
    readonly bottom: number;
}

export interface StopLanding {
    readonly element: HTMLElement;
    readonly generation: number;
    aimed: number | null;
}

export const findStreamingReply = (node: HTMLElement): HTMLElement | null => {
    const replies = node.querySelectorAll<HTMLElement>('[data-streaming-reply]');
    return replies[replies.length - 1] ?? null;
};

export const readFollowStop = (node: HTMLElement, reply: HTMLElement): FollowStop => {
    const rect = reply.getBoundingClientRect();
    const offset = node.scrollTop - node.getBoundingClientRect().top;
    const turnId = reply.closest<HTMLElement>('[data-turn-row]')?.dataset.turnRow;
    const header = turnId
        ? node.querySelector<HTMLElement>(`[data-turn-id="${CSS.escape(turnId)}"] > [data-turn-sticky-header]`)
        : null;
    const headerHeight = header ? header.getBoundingClientRect().height : 0;
    return {
        element: reply,
        limit: Math.max(0, rect.top + offset - headerHeight - REPLY_START_GAP_PX),
        bottom: rect.bottom + offset,
    };
};

export const resolveStopLandingTarget = (
    node: HTMLElement,
    pending: StopLanding,
    generation: number,
    footerSize: number,
): number | null => {
    if (pending.generation !== generation || !pending.element.isConnected) return null;
    const stop = readFollowStop(node, pending.element);
    const end = Math.max(0, node.scrollHeight - node.clientHeight);
    if (stop.limit >= end) return null;
    if (stop.bottom - stop.limit <= node.clientHeight - footerSize) return null;
    return Math.abs(stop.limit - node.scrollTop) <= 1 ? null : stop.limit;
};
