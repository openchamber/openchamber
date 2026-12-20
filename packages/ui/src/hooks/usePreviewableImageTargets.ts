import React from 'react';

const MARK = 'data-oc-previewable';

export const usePreviewableImageTargets = (
    selector: string,
    isPreviewable: (image: HTMLImageElement) => boolean,
): ((scope: HTMLElement | null) => (() => void) | undefined) => {
    const isPreviewableRef = React.useRef(isPreviewable);
    isPreviewableRef.current = isPreviewable;
    return React.useCallback((scope: HTMLElement | null) => {
        if (!scope) return undefined;
        const mark = () => {
            for (const image of scope.querySelectorAll<HTMLImageElement>(selector)) {
                if (image.hasAttribute(MARK) || !isPreviewableRef.current(image)) continue;
                image.setAttribute(MARK, '');
                image.tabIndex = 0;
                image.setAttribute('role', 'button');
            }
        };
        mark();
        const observer = new MutationObserver(mark);
        observer.observe(scope, { childList: true, subtree: true });
        scope.addEventListener('load', mark, true);
        return () => {
            observer.disconnect();
            scope.removeEventListener('load', mark, true);
        };
    }, [selector]);
};
