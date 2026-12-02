import { useLayoutEffect, useRef } from 'react';

export function useQueueActionScope(queueKey: string | null) {
    const signal = useRef<AbortSignal | null>(null);
    useLayoutEffect(() => {
        const scope = new AbortController();
        signal.current = scope.signal;
        return () => scope.abort();
    }, [queueKey]);
    return signal;
}
