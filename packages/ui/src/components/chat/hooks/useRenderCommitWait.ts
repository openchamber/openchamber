import React from 'react';

import type { ChatMessageEntry } from '../lib/turns/types';
import { afterDelay } from '@/lib/timing/afterDelay';

const RENDER_COMMIT_WAIT_LIMIT_MS = 250;

export const useRenderCommitWait = (messages: ChatMessageEntry[]) => {
    const committedMessagesRef = React.useRef(messages);
    const resolversRef = React.useRef<Array<() => void>>([]);

    const releaseRenderWaits = React.useCallback(() => {
        const resolvers = resolversRef.current;
        if (resolvers.length === 0) return;
        resolversRef.current = [];
        resolvers.forEach((resolve) => resolve());
    }, []);

    const noteRenderCommit = React.useCallback((committed: ChatMessageEntry[]) => {
        committedMessagesRef.current = committed;
        releaseRenderWaits();
    }, [releaseRenderWaits]);

    const waitForRenderCommit = React.useCallback((): Promise<void> => new Promise((resolve) => {
        const cancelLimit = afterDelay(RENDER_COMMIT_WAIT_LIMIT_MS, resolve);
        resolversRef.current.push(() => {
            cancelLimit();
            resolve();
        });
    }), []);

    const waitUntilDrawn = React.useCallback(async (isDrawn: (committed: ChatMessageEntry[]) => boolean): Promise<void> => {
        if (!isDrawn(committedMessagesRef.current)) await waitForRenderCommit();
    }, [waitForRenderCommit]);

    return { noteRenderCommit, releaseRenderWaits, waitForRenderCommit, waitUntilDrawn };
};
