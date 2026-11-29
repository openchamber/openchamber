export const formatDuration = (start: number, end?: number, now: number = Date.now()) => {
    if (end === undefined) {
        return `${Math.floor(Math.max(0, now - start) / 1000)}s`;
    }
    const seconds = Math.max(0, end - start) / 1000;
    return `${Math.max(0.1, seconds).toFixed(1)}s`;
};
