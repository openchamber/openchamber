import React from 'react';
import { onNextFrame } from '@/lib/timing/onNextFrame';
import { resolveTimelineIsAtEnd, type TimelineListMeasurementState } from '@/components/chat/lib/scroll/timelineScrollAnchoring';

type EndList = { getState: () => TimelineListMeasurementState & { readonly contentLength: number } };

export const useTurnEndArrival = (input: {
    sessionIsWorking: boolean;
    listRef: React.RefObject<EndList | null>;
    isAtEndRef: React.RefObject<boolean>;
    userGenerationRef: React.RefObject<number>;
    followStoppedAtGenerationRef: React.RefObject<number | null>;
    onIsAtEndChange: (isAtEnd: boolean) => void;
}): void => {
    const { sessionIsWorking, listRef, isAtEndRef, userGenerationRef, followStoppedAtGenerationRef, onIsAtEndChange } = input;
    React.useEffect(() => {
        if (sessionIsWorking) return;
        const list = listRef.current;
        const generation = userGenerationRef.current;
        const planned = () => list !== null && listRef.current === list && !isAtEndRef.current
            && followStoppedAtGenerationRef.current === generation && userGenerationRef.current === generation;
        if (!planned()) return;
        return onNextFrame(() => {
            if (planned() && list && resolveTimelineIsAtEnd(list.getState())) onIsAtEndChange(true);
        });
    }, [followStoppedAtGenerationRef, isAtEndRef, listRef, onIsAtEndChange, sessionIsWorking, userGenerationRef]);
};
