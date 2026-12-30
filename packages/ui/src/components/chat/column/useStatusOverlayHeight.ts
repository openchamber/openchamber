import React from 'react';
import { isTouchLayout } from '../timeline/timelineMetrics';

const STATUS_OVERLAY_RESERVED_HEIGHT = 40;
const TOUCH_STATUS_OVERLAY_RESERVED_HEIGHT = 46;

export const useStatusOverlayHeight = () => {
    const [statusOverlayHeight, setStatusOverlayHeight] = React.useState(0);
    const reservedHeight = isTouchLayout() ? TOUCH_STATUS_OVERLAY_RESERVED_HEIGHT : STATUS_OVERLAY_RESERVED_HEIGHT;
    const composerOverlayHeight = Math.max(reservedHeight, statusOverlayHeight);
    const statusOverlayObserverRef = React.useRef<ResizeObserver | null>(null);
    const onStatusOverlayNode = React.useCallback((node: HTMLDivElement | null) => {
        statusOverlayObserverRef.current?.disconnect();
        statusOverlayObserverRef.current = null;
        if (!node || !globalThis.ResizeObserver) {
            setStatusOverlayHeight(0);
            return;
        }
        const update: ResizeObserverCallback = ([entry]) => {
            const height = (entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height) + 8;
            setStatusOverlayHeight((prev) => (Math.abs(prev - height) < 1 ? prev : height));
        };
        const observer = new ResizeObserver(update);
        observer.observe(node, { box: 'border-box' });
        statusOverlayObserverRef.current = observer;
    }, []);
    React.useEffect(() => () => {
        statusOverlayObserverRef.current?.disconnect();
        statusOverlayObserverRef.current = null;
    }, []);

    return { composerOverlayHeight, onStatusOverlayNode };
};
