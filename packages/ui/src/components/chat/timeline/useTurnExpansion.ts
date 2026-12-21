import React from 'react';

import { deepExpansionKey } from '../lib/turns/timelineRows';
import type { ToggleTurnActivity } from './types';

const TURN_EXPANSION_CACHE_MAX = 4000;
const turnExpansionCache = new Map<string, boolean>();

const writeTurnExpansionCache = (turnId: string, expanded: boolean): void => {
    turnExpansionCache.delete(turnId);
    turnExpansionCache.set(turnId, expanded);
    if (turnExpansionCache.size > TURN_EXPANSION_CACHE_MAX) {
        const oldest = turnExpansionCache.keys().next().value;
        if (oldest !== undefined) turnExpansionCache.delete(oldest);
    }
};

export const useTurnExpansion = () => {
    const [turnExpansion, setTurnExpansion] = React.useState<Map<string, boolean>>(() => new Map(turnExpansionCache));

    const toggleTurnActivity = React.useCallback<ToggleTurnActivity>((key, options) => {
        setTurnExpansion((previous) => {
            const deepKey = deepExpansionKey(key);
            const wasDeep = previous.get(key) === true && previous.get(deepKey) === true;
            const expanded = options?.deep ? !wasDeep : options?.open ?? previous.get(key) !== true;
            const next = new Map(previous).set(key, expanded);
            writeTurnExpansionCache(key, expanded);
            if (expanded && options?.deep) {
                next.set(deepKey, true);
                writeTurnExpansionCache(deepKey, true);
            } else if (!expanded) {
                next.delete(deepKey);
                turnExpansionCache.delete(deepKey);
            }
            return next;
        });
    }, []);

    const turnExpansionRef = React.useRef(turnExpansion);
    turnExpansionRef.current = turnExpansion;

    const expandTurnActivity = React.useCallback((turnId: string): boolean => {
        if (turnExpansionRef.current.get(turnId) === true) return false;
        writeTurnExpansionCache(turnId, true);
        setTurnExpansion((previous) => new Map(previous).set(turnId, true));
        return true;
    }, []);

    return { turnExpansion, toggleTurnActivity, expandTurnActivity };
};
