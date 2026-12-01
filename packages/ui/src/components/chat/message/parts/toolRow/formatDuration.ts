import { formatMinutesOrHours } from '@/lib/timeFormat';

export const formatDuration = (start: number, end?: number, now: number = Date.now()) => {
    const elapsedMs = Math.max(0, (end ?? now) - start);
    if (elapsedMs >= 60_000) {
        return formatMinutesOrHours(Math.floor(elapsedMs / 1000));
    }
    if (end === undefined) {
        return `${Math.floor(elapsedMs / 1000)}s`;
    }
    return `${Math.max(0.1, elapsedMs / 1000).toFixed(1)}s`;
};
