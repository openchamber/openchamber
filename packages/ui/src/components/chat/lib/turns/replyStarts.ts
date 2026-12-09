import { isUnshownLiveText, visibleMessageParts } from './activityGroups';
import { AFTER_LAST_PART, type TimelineRow } from './timelineRows';
import type { ChatMessageEntry } from './types';

export type ReplyStartRow = {
    readonly messageId: string;
    readonly rowKey: string;
    readonly headKey: string | null;
};

type MessageRow = Extract<TimelineRow, { kind: 'turn-message' }>;

const rowDrawsProse = (row: MessageRow, message: ChatMessageEntry): boolean => {
    const { slice } = row;
    if (slice?.from?.partId === AFTER_LAST_PART.partId) return false;
    const parts = visibleMessageParts(message, true);
    let started = !slice?.from;
    for (const [index, part] of parts.entries()) {
        if (!started) {
            if (part.id !== slice?.from?.partId) continue;
            started = true;
        }
        if (slice?.to && (slice.to.offset === 0 ? part.id === slice.to.partId : parts[index - 1]?.id === slice.to.partId)) break;
        if (part.type === 'text' && !isUnshownLiveText(part, message)) return true;
    }
    return false;
};

export const findReplyStartRows = (rows: readonly TimelineRow[]): ReplyStartRow[] => {
    const starts: ReplyStartRow[] = [];
    const seen = new Set<string>();
    const headByTurn = new Map<string, string>();
    for (const row of rows) {
        if (row.kind === 'turn-head') {
            headByTurn.set(row.entry.turn.turnId, row.key);
            continue;
        }
        if (row.kind !== 'turn-message' || seen.has(row.messageId)) continue;
        const message = row.entry.turn.assistantMessages.find((candidate) => candidate.info.id === row.messageId);
        if (!message || message.info.role !== 'assistant' || !rowDrawsProse(row, message)) continue;
        seen.add(row.messageId);
        starts.push({ messageId: row.messageId, rowKey: row.key, headKey: headByTurn.get(row.entry.turn.turnId) ?? null });
    }
    return starts;
};
