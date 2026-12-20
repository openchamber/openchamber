import React from 'react';
import { settleWorkingTailInset } from '@/components/chat/composer/state/composerTailInset';
import { afterDelay } from '@/lib/timing/afterDelay';

const WORKING_RESERVE_SETTLE_MS = 600;

export const useComposerWorkingReserve = (
    column: HTMLElement | null,
    working: boolean,
    publish: React.RefObject<(() => void) | null>,
): void => {
    React.useLayoutEffect(() => {
        publish.current?.();
        if (!working || !column) return undefined;
        return afterDelay(WORKING_RESERVE_SETTLE_MS, () => {
            settleWorkingTailInset(column);
            publish.current?.();
        });
    }, [column, publish, working]);
};
