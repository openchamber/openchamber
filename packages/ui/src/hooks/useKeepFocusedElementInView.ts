import { useLayoutEffect, type RefObject } from 'react';

export function useKeepFocusedElementInView(ref: RefObject<HTMLElement | null>, enabled: boolean): void {
    useLayoutEffect(() => {
        const element = ref.current;
        if (enabled && element && element.ownerDocument.activeElement === element) {
            element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
    }, [ref, enabled]);
}
