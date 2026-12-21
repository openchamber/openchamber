import React from 'react';
import { useDurationTickerNow } from '@/hooks/useDurationTicker';
import { formatDuration } from './formatDuration';

export const LiveDuration: React.FC<{ start: number; end?: number; active: boolean }> = ({ start, end, active }) => {
    const now = useDurationTickerNow(active);

    return <>{formatDuration(start, end, now)}</>;
};
