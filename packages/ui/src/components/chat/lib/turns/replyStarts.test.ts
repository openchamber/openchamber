import { describe, expect, test } from 'bun:test';

import type { AssistantMessage, Part, ReasoningPart, TextPart, ToolPart } from '@/lib/opencode/model';
import { projectTurnRecords } from './projectTurnRecords';
import { findReplyStartRows } from './replyStarts';
import type { TimelineEntry } from './timelineEntries';
import { buildTimelineRows } from './timelineRows';
import type { ChatMessageEntry } from './types';

const text = (messageID: string, id: string, value: string): TextPart => ({ type: 'text', id, text: value, sessionID: 's', messageID, time: { start: 1, end: 2 } });
const reasoning = (messageID: string, id: string): ReasoningPart => ({ type: 'reasoning', id, text: 'Thinking', sessionID: 's', messageID, time: { start: 1, end: 2 } });
const tool = (messageID: string, id: string): ToolPart => ({
    type: 'tool', tool: 'shell', id, callID: id, sessionID: 's', messageID,
    state: { status: 'completed', input: {}, output: '', metadata: {}, time: { start: 1, end: 2 } },
});
const assistant = (id: string, at: number, parts: Part[], finish: AssistantMessage['finish'] = 'stop'): ChatMessageEntry => {
    const info: AssistantMessage = {
        id, sessionID: 's', role: 'assistant', time: { created: at, completed: at + 1 }, modelID: 'm', providerID: 'p', agent: 'build',
        cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, finish,
    };
    return { info, parts };
};
const user = (id: string, at: number): ChatMessageEntry => ({ info: { id, sessionID: 's', role: 'user', time: { created: at } }, parts: [text(id, `${id}-prompt`, 'Go')] });

const startsOf = (messages: ChatMessageEntry[], expanded: boolean) => {
    const { turns } = projectTurnRecords(messages);
    const entries: TimelineEntry[] = turns.map((turn, index) => ({ kind: 'turn', key: `turn:${turn.turnId}`, turn, isLastTurn: index === turns.length - 1 }));
    const expandedTurns = new Map<string, boolean>(expanded ? turns.map((turn) => [turn.turnId, true]) : []);
    const rows = buildTimelineRows(entries, { expandedTurns, showReasoningTraces: true }, []);
    return { rows, starts: findReplyStartRows(rows) };
};

const transcript = [
    user('u1', 1),
    assistant('a1', 2, [text('a1', 'a1-text', 'One')]),
    user('u2', 10),
    // A step whose first row draws only a call, with its note in the next row.
    assistant('step', 11, [tool('step', 'step-tool'), text('step', 'step-text', 'Checking')], 'tool-calls'),
    // Thirty calls before the answer: the answer is cut into a later row.
    assistant('a2', 12, [reasoning('a2', 'a2-reasoning'), ...Array.from({ length: 30 }, (_, index) => tool('a2', `a2-tool-${index}`)), text('a2', 'a2-text', 'Two')]),
    user('u3', 20),
    assistant('calls', 21, [reasoning('calls', 'calls-reasoning'), tool('calls', 'calls-tool')], 'tool-calls'),
    assistant('a3', 22, [text('a3', 'a3-text', 'Three')]),
];

describe('findReplyStartRows', () => {
    test('names the row each reply prose starts in, with its turn prompt row', () => {
        const { starts } = startsOf(transcript, false);
        expect(starts).toEqual([
            { messageId: 'a1', rowKey: 'step:a1', headKey: 'turn:u1' },
            { messageId: 'a2', rowKey: 'step:a2:a2-text:0', headKey: 'turn:u2' },
            { messageId: 'a3', rowKey: 'step:a3', headKey: 'turn:u3' },
        ]);
    });

    test('a message whose prose starts in a later row is a start there, one without prose is none', () => {
        const { rows, starts } = startsOf(transcript, true);
        const stepRows = rows.filter((row) => row.kind === 'turn-message' && row.messageId === 'step').map((row) => row.key);
        expect(stepRows).toEqual(['step:step', 'step:step:step-text:0']);
        expect(starts.map((start) => [start.messageId, start.rowKey])).toEqual([
            ['a1', 'step:a1'],
            ['step', 'step:step:step-text:0'],
            ['a2', 'step:a2:a2-text:0'],
            ['a3', 'step:a3'],
        ]);
        expect(starts.some((start) => start.messageId === 'calls')).toBe(false);
    });

    test('a row cut on a reasoning part does not hide the answer after it', () => {
        const messages = [
            user('u1', 1),
            assistant('a', 2, [...Array.from({ length: 25 }, (_, index) => reasoning('a', `r${index}`)), text('a', 'a-text', 'Answer')]),
        ];
        const { rows, starts } = startsOf(messages, true);
        // The 25th reasoning part opens the row that also draws the answer.
        expect(rows.filter((row) => row.kind === 'turn-message').map((row) => row.key)).toEqual(['step:a', 'step:a:r24:0']);
        expect(starts.map((start) => [start.messageId, start.rowKey])).toEqual([['a', 'step:a:r24:0']]);
    });
});
