import { isHiddenUserMessage } from '../../message/hiddenUserMessage';
import type { TimelineRow } from './timelineRows';
import type { ChatMessageEntry } from './types';

export const turnHeaderCanStick = (userMessage: ChatMessageEntry): boolean => (
    userMessage.info.role === 'user' && !isHiddenUserMessage(userMessage)
);

export const stickyRowIndicesOf = (rows: readonly TimelineRow[]): number[] | undefined => {
    const indices: number[] = [];
    rows.forEach((row, index) => {
        if (row.kind === 'turn-head' && !row.sessionPrompt && turnHeaderCanStick(row.entry.turn.userMessage)) indices.push(index);
        else if (row.kind === 'turn-message' && row.questionSticks) indices.push(index);
    });
    return indices.length > 0 ? indices : undefined;
};

export const endsStickySpan = (row: TimelineRow): boolean => (
    row.kind === 'turn-head' || row.kind === 'ungrouped' || (row.kind === 'turn-message' && row.questionSticks === true)
);

export const STICKY_ROW_OFFSET = '--sticky-row-offset';
export const STICKY_ROW_OFFSET_EVENT = 'stickyrowoffset';

export const publishStickyRowOffset = (element: HTMLElement, offset: number): void => {
    const value = offset > 0 ? `${offset}px` : '';
    if (element.style.getPropertyValue(STICKY_ROW_OFFSET) === value) return;
    if (value) element.style.setProperty(STICKY_ROW_OFFSET, value);
    else element.style.removeProperty(STICKY_ROW_OFFSET);
    element.dispatchEvent(new Event(STICKY_ROW_OFFSET_EVENT, { bubbles: true }));
};
