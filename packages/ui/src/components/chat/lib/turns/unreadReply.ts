import type { TimelineEntry } from './timelineEntries';
import type { TimelineRow } from './timelineRows';
import { turnAnsweredAt } from './exchanges';

export type UnreadReplyRow = { readonly rowKey: string; readonly messageId: string };

export const findUnreadReplyRow = (
    entries: readonly TimelineEntry[],
    rows: readonly TimelineRow[],
    unreadSince: number | undefined,
    working: boolean,
): UnreadReplyRow | null => {
    if (unreadSince === undefined) return null;
    const unread = entries.find((entry) => entry.kind === 'turn' && !(working && entry.isLastTurn) && (turnAnsweredAt(entry.turn) ?? 0) > unreadSince);
    if (unread?.kind !== 'turn') return null;
    const { turn } = unread;
    for (const row of rows) {
        if (row.kind === 'ungrouped' || row.kind === 'turn-head' || row.kind === 'quick-push-record') continue;
        const holdsTurn = row.kind === 'earlier-lines' && !row.open
            ? row.hiddenTurnIds.includes(turn.turnId)
            : row.entry.turn.turnId === turn.turnId;
        if (!holdsTurn) continue;
        const messageId = row.kind === 'turn-message' ? row.messageId : turn.assistantMessages[0]?.info.id;
        return messageId === undefined ? null : { rowKey: row.key, messageId };
    }
    return null;
};
