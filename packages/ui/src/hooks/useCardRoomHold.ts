import React from 'react';
import { flushSync } from 'react-dom';
import { createCardRoomHold, type CardRoomHold } from '@/components/chat/lib/scroll/cardRoomHold';
import type { TimelineListHandle } from '@/components/chat/lib/scroll/timelineListHandle';

export const useCardRoomHold = ({ cardRoomRef, scrollNode, listRef, isAtEndRef, restoreRef, isLiveFollowActive, onIsAtEndChange, offerEnd, goToBottom }: {
    cardRoomRef: React.RefObject<CardRoomHold | null>;
    scrollNode: HTMLElement | null;
    listRef: React.RefObject<TimelineListHandle | null>;
    isAtEndRef: React.RefObject<boolean>;
    restoreRef: React.RefObject<object | null>;
    isLiveFollowActive: () => boolean;
    onIsAtEndChange: (isAtEnd: boolean) => void;
    offerEnd: () => void;
    goToBottom: () => void;
}): void => {
    React.useEffect(() => {
        if (!scrollNode) return;
        const hold = createCardRoomHold({
            node: scrollNode,
            getState: () => listRef.current?.getState(),
            isReader: () => !isLiveFollowActive() && restoreRef.current === null,
            isNearEnd: () => isAtEndRef.current,
            onLeftEnd: () => onIsAtEndChange(false),
            onReachedEnd: () => {
                isAtEndRef.current = false;
                onIsAtEndChange(true);
            },
            onGap: () => flushSync(offerEnd),
            goToEnd: goToBottom,
            keepPlace: () => listRef.current?.keepPlace?.(),
        });
        cardRoomRef.current = hold;
        return () => {
            hold.dispose();
            if (cardRoomRef.current === hold) cardRoomRef.current = null;
        };
    }, [cardRoomRef, goToBottom, isAtEndRef, isLiveFollowActive, listRef, offerEnd, onIsAtEndChange, restoreRef, scrollNode]);
};
