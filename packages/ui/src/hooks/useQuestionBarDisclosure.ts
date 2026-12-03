import React from 'react';

export const useQuestionBarDisclosure = () => {
    const [open, setOpen] = React.useState(false);
    const cardRef = React.useRef<HTMLButtonElement>(null);
    const barRef = React.useRef<HTMLButtonElement>(null);
    const wasOpen = React.useRef(false);
    React.useLayoutEffect(() => {
        if (wasOpen.current === open) return;
        wasOpen.current = open;
        const target = open ? cardRef.current : (barRef.current ?? cardRef.current);
        target?.focus({ preventScroll: true });
    }, [open]);
    const toggle = React.useCallback(() => {
        setOpen((current) => !current);
    }, []);
    const close = React.useCallback(() => {
        setOpen(false);
    }, []);
    return { open, toggle, close, cardRef, barRef };
};
