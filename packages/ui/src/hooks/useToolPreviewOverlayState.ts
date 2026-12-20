import { useEffect, useRef, useState } from 'react';
import { afterDelay } from '@/lib/timing/afterDelay';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { useUIStore } from '@/stores/useUIStore';

export type ToolPreviewLifecycle = {
    onOpenChangeComplete?: (open: boolean) => void;
    returnFocus?: HTMLElement;
};

const PREVIEW_ANIMATION_MS = 150;

export function useToolDialogEntry(open: boolean, animateEntry: boolean): boolean {
    const [ready, setReady] = useState(!animateEntry);
    useEffect(() => {
        if (!ready && open) setReady(true);
    }, [open, ready]);
    const setImagePreviewOpen = useUIStore((state) => state.setImagePreviewOpen);
    useEffect(() => {
        if (!open) return;
        setImagePreviewOpen(true);
        return () => setImagePreviewOpen(false);
    }, [open, setImagePreviewOpen]);
    return open && ready;
}

export function useToolPreviewOverlayState(open: boolean, { onOpenChangeComplete, returnFocus }: ToolPreviewLifecycle) {
    const rootRef = useRef<HTMLDivElement>(null);
    const [isRendered, setIsRendered] = useState(open);
    const [isVisible, setIsVisible] = useState(open);
    const [isTransitioning, setIsTransitioning] = useState(false);

    useEffect(() => {
        setIsTransitioning(true);
        if (open) {
            setIsRendered(true);
            const cancelFrame = onNextFrame(() => setIsVisible(true));
            const cancelTransition = afterDelay(PREVIEW_ANIMATION_MS, () => setIsTransitioning(false));
            return () => {
                cancelFrame();
                cancelTransition();
            };
        }

        setIsVisible(false);
        const root = rootRef.current;
        const restoreFocus = root?.contains(root.ownerDocument.activeElement);
        return afterDelay(PREVIEW_ANIMATION_MS, () => {
            if (restoreFocus && root?.contains(root.ownerDocument.activeElement) && returnFocus?.isConnected) {
                returnFocus.focus({ preventScroll: true });
            }
            setIsRendered(false);
            setIsTransitioning(false);
            onOpenChangeComplete?.(false);
        });
    }, [onOpenChangeComplete, open, returnFocus]);

    return { isRendered, isVisible, isTransitioning, rootRef };
}
