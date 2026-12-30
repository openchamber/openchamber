import React from 'react';

export function useStepFromFirstLine(bodyRef: React.RefObject<HTMLDivElement | null>, step: number) {
    const shownStep = React.useRef(step);
    React.useLayoutEffect(() => {
        if (shownStep.current === step) return;
        shownStep.current = step;
        bodyRef.current?.scrollTo({ top: 0 });
        bodyRef.current?.querySelector('.typography-meta')?.scrollIntoView({ block: 'nearest' });
    }, [bodyRef, step]);
}
