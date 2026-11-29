import React from 'react';
import { scheduleDeferredToolBodyMount } from '@/components/chat/message/parts/toolRow/deferredExpandedContent';

export const useDeferredExpandedContent = (isExpanded: boolean) => {
    const [shouldRender, setShouldRender] = React.useState(isExpanded);
    const mountedRef = React.useRef(false);

    React.useEffect(() => {
        if (!isExpanded) {
            mountedRef.current = true;
            setShouldRender(false);
            return;
        }
        if (!mountedRef.current) {
            mountedRef.current = true;
            setShouldRender(true);
            return;
        }
        return scheduleDeferredToolBodyMount(() => setShouldRender(true));
    }, [isExpanded]);

    return shouldRender;
};
