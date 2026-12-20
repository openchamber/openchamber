const REPLY_START_GAP_PX = 16;

interface FollowStop {
    readonly element: HTMLElement;
    readonly limit: number;
    readonly bottom: number;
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
