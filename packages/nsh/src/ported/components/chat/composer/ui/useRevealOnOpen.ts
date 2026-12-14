import React from 'react';
import type { ViewRef } from 'nsh';

// What the hook needs of the field: an NSH view ref (`ViewRef`, `InputRef`, `ScrollRef`) has it.
export type RevealTarget = Pick<ViewRef, 'reveal'>;

export const useRevealOnOpen = (ref: React.RefObject<RevealTarget | null>, open: boolean): void => {
    const revealedRef = React.useRef(false);
    React.useEffect(() => {
        if (!open || revealedRef.current) return;
        revealedRef.current = true;
        // scrollIntoView({ block: 'nearest' }) moves the scroll views around it only as far as it must,
        // on both axes, and jumps; NSH's reveal animates unless told not to.
        ref.current?.reveal({ vertical: 'nearest', horizontal: 'nearest', animated: false });
    }, [open, ref]);
};
