import React from 'react';

import { STICKY_ROW_OFFSET, STICKY_ROW_OFFSET_EVENT } from '@/components/chat/lib/turns/stickyPrompt';

export const useStickyRowCovered = (enabled: boolean, handoverPx: number) => {
    const flowRef = React.useRef<HTMLDivElement>(null);
    const [covered, setCovered] = React.useState(false);
    React.useEffect(() => {
        const flow = flowRef.current;
        const chat = flow?.closest<HTMLElement>('[data-scrollbar="chat"]');
        if (!enabled || !flow || !chat) {
            setCovered(false);
            return;
        }
        const check = (row: HTMLElement) => {
            const offset = Number.parseFloat(row.style.getPropertyValue(STICKY_ROW_OFFSET)) || 0;
            setCovered(offset > 0 && offset > flow.offsetHeight - handoverPx);
        };
        const onOffset = (event: Event) => {
            if (event.target instanceof HTMLElement && event.target.contains(flow)) check(event.target);
        };
        chat.addEventListener(STICKY_ROW_OFFSET_EVENT, onOffset);
        return () => chat.removeEventListener(STICKY_ROW_OFFSET_EVENT, onOffset);
    }, [enabled, handoverPx]);
    return { flowRef, covered };
};
