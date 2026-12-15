import React from 'react';

import { registerBackLayer } from '@/lib/mobileBackLayers';

export const usePreviewDismissLayer = (open: boolean, onOpenChange: (open: boolean) => void, stepBack?: () => boolean): void => {
    const handlersRef = React.useRef({ onOpenChange, stepBack });
    React.useLayoutEffect(() => {
        handlersRef.current = { onOpenChange, stepBack };
    }, [onOpenChange, stepBack]);

    React.useEffect(() => {
        if (!open) {
            return;
        }

        const back = () => {
            const handlers = handlersRef.current;
            if (handlers.stepBack?.()) return;
            handlers.onOpenChange(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            if (event.repeat) {
                event.preventDefault();
                return;
            }
            back();
        };

        window.addEventListener('keydown', onKeyDown, { capture: true });
        const unregister = registerBackLayer(back, () => handlersRef.current.onOpenChange(false));
        return () => {
            window.removeEventListener('keydown', onKeyDown, { capture: true });
            unregister();
        };
    }, [open]);
};
