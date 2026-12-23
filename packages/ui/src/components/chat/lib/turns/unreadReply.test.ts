import { describe, expect, test } from 'bun:test';

import type { Message, Part } from '@/lib/opencode/model';
import { projectTurnRecords } from './projectTurnRecords';
import type { TimelineEntry } from './timelineEntries';
import { buildTimelineRows } from './timelineRows';
import type { ChatMessageEntry } from './types';
import { findUnreadReplyRow } from './unreadReply';

const text = (id: string, value: string): Part => ({ type: 'text', id: `${id}-text`, text: value, sessionID: 's', messageID: id });
const user = (id: string, at: number): ChatMessageEntry => {
    const info: Message = { id, sessionID: 's', role: 'user', time: { created: at } };
    return { info, parts: [text(id, 'Do it')] };
};
const answer = (id: string, completed: number, finish: 'stop' | 'tool-calls' = 'stop'): ChatMessageEntry => ({
    info: {
        id, sessionID: 's', role: 'assistant', time: { created: completed - 1, completed }, modelID: 'm', providerID: 'p', agent: 'build',
        cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, finish,
    },
    parts: [text(id, `Answer ${id}`)],
});

const transcript = (messages: ChatMessageEntry[]) => {
    const { turns } = projectTurnRecords(messages);
    const entries: TimelineEntry[] = turns.map((turn, index) => ({ kind: 'turn', key: `turn:${turn.turnId}`, turn, isLastTurn: index === turns.length - 1 }));
    const rows = buildTimelineRows(entries, { expandedTurns: new Map(), showReasoningTraces: false }, []);
    return { entries, rows };
};

describe('findUnreadReplyRow', () => {
    const { entries, rows } = transcript([user('u1', 10), answer('a1', 20), user('u2', 30), answer('a2', 40), user('u3', 50), answer('a3', 60)]);

    test('names the first row after the prompt of the first turn answered since the last view', () => {
        const found = findUnreadReplyRow(entries, rows, 25, false);
        const firstOfSecondTurn = rows.find((row) => row.kind !== 'ungrouped' && row.kind !== 'turn-head' && row.entry.turn.turnId === 'u2');
        expect(found?.rowKey).toBe(firstOfSecondTurn?.key);
        expect(found?.messageId).toBe('a2');
    });

    test('finds nothing when every answer was seen, or when the session has no view to compare with', () => {
        expect(findUnreadReplyRow(entries, rows, 60, false)).toBeNull();
        expect(findUnreadReplyRow(entries, rows, undefined, false)).toBeNull();
    });

    test('the turn still running is not an unread reply, an earlier one is', () => {
        expect(findUnreadReplyRow(entries, rows, 45, true)).toBeNull();
        expect(findUnreadReplyRow(entries, rows, 25, true)?.messageId).toBe('a2');
    });

    test('a prompt sent between tool steps does not turn progress into an unread reply', () => {
        const messages = [user('u1', 10), answer('step', 20, 'tool-calls'), user('u2', 30)];
        const running = transcript([...messages, answer('next', 40, 'tool-calls')]);
        expect(findUnreadReplyRow(running.entries, running.rows, 0, true)).toBeNull();
        const finished = transcript([...messages, answer('final', 50)]);
        expect(findUnreadReplyRow(finished.entries, finished.rows, 0, false)?.messageId).toBe('final');
    });

    test('a session never viewed starts at its first answer', () => {
        expect(findUnreadReplyRow(entries, rows, 0, false)?.messageId).toBe('a1');
    });
});
