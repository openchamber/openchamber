import React from 'react';

import { onNextFrame } from '@/lib/timing/onNextFrame';

export const useShownAfterFrame = (open: boolean): boolean => {
    const [shown, setShown] = React.useState(false);
    React.useEffect(() => {
        if (!open) {
            setShown(false);
            return undefined;
        }
        return onNextFrame(() => setShown(true));
    }, [open]);
    return shown;
};
