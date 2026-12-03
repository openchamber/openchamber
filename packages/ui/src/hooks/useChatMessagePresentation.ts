import React from 'react';
import type { StreamPhase } from '@/components/chat/message/types';

export function useStickyDisplayValue<T>(value: T | null | undefined): T | null | undefined {
    const [stickyValue, setStickyValue] = React.useState(value);
    React.useEffect(() => {
        if (value != null) setStickyValue(value);
    }, [value]);
    return value ?? stickyValue;
}

export function useConsumeUserAnimation(messageId: string, enabled: boolean, consume: ((messageId: string) => void) | undefined): void {
    React.useEffect(() => {
        if (enabled) consume?.(messageId);
    }, [messageId, enabled, consume]);
}

export function useStartedStreamingHeader(messageId: string, isHeader: boolean, phase: StreamPhase): boolean {
    const [started, setStarted] = React.useState(false);
    React.useEffect(() => {
        setStarted(false);
    }, [messageId]);
    React.useEffect(() => {
        if (messageId && isHeader && (phase === 'streaming' || phase === 'cooldown')) setStarted(true);
    }, [isHeader, messageId, phase]);
    return started;
}

export function useHasEverStreamedMessage(messageId: string, isStreaming: boolean): boolean {
    const hasEverStreamed = React.useRef(false);
    React.useEffect(() => {
        hasEverStreamed.current = false;
    }, [messageId]);
    if (isStreaming) hasEverStreamed.current = true;
    return hasEverStreamed.current;
}
