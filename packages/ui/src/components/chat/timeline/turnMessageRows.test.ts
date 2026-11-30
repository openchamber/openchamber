import { describe, expect, test } from 'bun:test';

import type { AssistantMessage, Part, UserMessage } from '@/lib/opencode/model';
import { projectTurnRecords } from '../lib/turns/projectTurnRecords';
import type { ChatMessageEntry } from '../lib/turns/types';
import { isSameTurnMessageRow, type TurnMessageRowProps } from './turnMessageRows';
import type { TurnEntry } from './types';

const text = (messageID: string, id: string, content: string): Part => ({ type: 'text', id, text: content, sessionID: 'session', messageID });
const tool = (messageID: string, id: string): Part => ({
    type: 'tool', tool: 'glob', id, callID: id, sessionID: 'session', messageID,
    state: { status: 'completed', input: { pattern: '*.md' }, output: 'README.md', metadata: {}, time: { start: 1, end: 2 } },
});
const user = (id: string): ChatMessageEntry => {
    const info: UserMessage = { id, sessionID: 'session', role: 'user', time: { created: 1 } };
    return { info, parts: [text(id, `${id}-text`, 'Do it.')] };
};
const assistant = (id: string, parts: Part[], completed?: number, extra?: Partial<AssistantMessage>): ChatMessageEntry => {
    const info: AssistantMessage = {
        id, sessionID: 'session', role: 'assistant', time: completed ? { created: 2, completed } : { created: 2 },
        modelID: 'model', providerID: 'provider', agent: 'build',
        cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, ...extra,
    };
    return { info, parts };
};

const step1 = assistant('a1', [tool('a1', 't1')], 3);
const step2 = assistant('a2', [text('a2', 'x2', 'Looking.'), tool('a2', 't2')], 4);
const step3 = assistant('a3', [text('a3', 'x3', 'The answer so')]);

const entryOf = (messages: ChatMessageEntry[], extra?: Partial<TurnEntry>): TurnEntry => {
    const [turn] = projectTurnRecords(messages).turns;
    return { kind: 'turn', key: `turn:${turn.turnId}`, turn, isLastTurn: true, ...extra };
};

const base = [user('u1'), step1, step2, step3];
const firstEntry = entryOf(base);

const rowFor = (messageId: string, extra?: { final?: boolean; underFold?: boolean }): TurnMessageRowProps['row'] => ({
    kind: 'turn-message', key: `step:${messageId}`, messageId, slice: null, final: extra?.final ?? false,
    entry: firstEntry, underFold: extra?.underFold ?? false, finalMessageId: undefined, gapBelow: false, sessionPrompt: false, depth: 0,
});

const props = (row: TurnMessageRowProps['row'], entry: TurnEntry, extra?: Partial<TurnMessageRowProps>): TurnMessageRowProps => ({
    row, entry, sessionIsWorking: true, activeStreamingMessageId: 'a3', activeStreamingPhase: 'streaming', ...extra,
});

const same = (messageId: string, next: TurnEntry, extra?: Partial<TurnMessageRowProps>) => {
    const row = rowFor(messageId);
    return isSameTurnMessageRow(props(row, firstEntry), props(row, next, extra));
};

describe('isSameTurnMessageRow', () => {
    test('a reprojected turn with the same messages keeps every step row', () => {
        const next = entryOf([...base]);
        expect(next.turn).not.toBe(firstEntry.turn);
        for (const id of ['a1', 'a2', 'a3']) expect(same(id, next)).toBe(true);
    });

    test('streamed text redraws only the step it lands in', () => {
        const next = entryOf([user('u1'), step1, step2, assistant('a3', [text('a3', 'x3', 'The answer so far')])]);
        expect(same('a1', next)).toBe(true);
        expect(same('a2', next)).toBe(true);
        expect(same('a3', next)).toBe(false);
    });

    test('a new last step redraws the step that stops being last and the step that joins', () => {
        const step4 = assistant('a4', []);
        const next = entryOf([user('u1'), step1, step2, assistant('a3', [text('a3', 'x3', 'The answer so')], 5), step4]);
        expect(same('a1', next, { activeStreamingMessageId: 'a4' })).toBe(false);
        const row = rowFor('a2');
        const before = props(row, entryOf([...base, step4]), { activeStreamingMessageId: 'a4' });
        expect(isSameTurnMessageRow(before, props(row, next, { activeStreamingMessageId: 'a4' }))).toBe(true);
        expect(same('a3', next)).toBe(false);
    });

    test('earlier step text reaches the last step', () => {
        const next = entryOf([user('u1'), step1, assistant('a2', [text('a2', 'x2', 'Looking closer.'), tool('a2', 't2')], 4), step3]);
        expect(same('a2', next)).toBe(false);
        expect(same('a3', next)).toBe(false);
        expect(same('a1', next)).toBe(true);
    });

    test('the step that opens the answer text moves', () => {
        const next = entryOf([user('u1'), assistant('a1', [text('a1', 'x1', 'First.'), tool('a1', 't1')], 3), step2, step3]);
        expect(same('a1', next)).toBe(false);
        expect(same('a2', next)).toBe(false);
    });

    test('the streaming step completing redraws every step, whose parts read its phase', () => {
        const next = entryOf([user('u1'), step1, step2, assistant('a3', [text('a3', 'x3', 'The answer so')], 9)]);
        expect(same('a3', next)).toBe(false);
        expect(same('a1', next)).toBe(false);
    });

    test('the next entry\'s first message reaches the last step only', () => {
        const next = entryOf([...base], { nextEntryFirstMessage: user('u2') });
        expect(same('a3', next)).toBe(false);
        expect(same('a2', next)).toBe(true);
    });

    test('the turn stopping being the latest redraws every step', () => {
        const next = entryOf([...base], { isLastTurn: false });
        for (const id of ['a1', 'a2', 'a3']) expect(same(id, next)).toBe(false);
    });

    test('tools and reasoning appearing in the turn redraw every step', () => {
        const reasoning: Part = { type: 'reasoning', id: 'r3', text: 'Hmm.', sessionID: 'session', messageID: 'a3', time: { start: 1 } };
        const noTools = [user('u1'), assistant('a1', [text('a1', 'x1', 'One.')], 3), assistant('a2', [text('a2', 'x2', 'Two.')], 4), assistant('a3', [text('a3', 'x3', 'Three')])];
        const before = entryOf(noTools);
        const after = entryOf([...noTools.slice(0, 3), assistant('a3', [reasoning, text('a3', 'x3', 'Three')])]);
        expect(after.turn.hasReasoning).toBe(true);
        const row = rowFor('a1');
        expect(isSameTurnMessageRow(props(row, before), props(row, after))).toBe(false);
        const withTool = entryOf([...noTools.slice(0, 3), assistant('a3', [text('a3', 'x3', 'Three'), tool('a3', 't3')])]);
        expect(withTool.turn.hasTools).toBe(true);
        expect(isSameTurnMessageRow(props(row, before), props(row, withTool))).toBe(false);
    });

    test('a variant on a step reaches the first step', () => {
        const next = entryOf([user('u1'), assistant('a1', [tool('a1', 't1')], 3, { variant: 'high' }), step2, step3]);
        expect(same('a1', next)).toBe(false);
    });

    test('a streaming phase or working state the row shows is compared', () => {
        const next = entryOf([...base]);
        expect(same('a3', next, { activeStreamingPhase: 'cooldown' })).toBe(false);
        expect(same('a3', next, { sessionIsWorking: false })).toBe(false);
        expect(same('a1', next, { activeStreamingMessageId: 'a1' })).toBe(false);
    });

    test('a step that stops being last redraws though its message and the stream stay the same', () => {
        const next = entryOf([...base, assistant('a4', [])]);
        expect(same('a3', next)).toBe(false);
        expect(same('a2', next)).toBe(true);
    });

    test('the stream moving to a new step without an explicit streaming id redraws the turn', () => {
        const next = entryOf([user('u1'), step1, step2, step3, assistant('a4', [])]);
        const row = rowFor('a1');
        const held = { activeStreamingMessageId: null };
        expect(isSameTurnMessageRow(props(row, firstEntry, held), props(row, entryOf([...base]), held))).toBe(true);
        expect(isSameTurnMessageRow(props(row, firstEntry, held), props(row, next, held))).toBe(false);
    });

    test('a variant on another step reaches the first step', () => {
        const next = entryOf([user('u1'), step1, assistant('a2', step2.parts, 4, { variant: 'high' }), step3]);
        expect(next.turn.assistantMessages[0]).toBe(step1);
        expect(same('a1', next)).toBe(false);
        expect(same('a2', next)).toBe(false);
    });

    test('the prompt time reaches the steps that carry the turn context', () => {
        const prompt = user('u1');
        const next = entryOf([{ ...prompt, info: { ...prompt.info, time: { created: 7 } } }, step1, step2, step3]);
        expect(same('a1', next)).toBe(false);
        expect(same('a3', next)).toBe(false);
    });

    test('rows that draw turn-wide content are always drawn again', () => {
        const next = entryOf([...base]);
        for (const row of [rowFor('a3', { final: true }), rowFor('a2', { underFold: true })]) {
            expect(isSameTurnMessageRow(props(row, firstEntry), props(row, next))).toBe(false);
        }
    });

    test('a different row or turn is never the same', () => {
        const next = entryOf([...base]);
        const row = rowFor('a1');
        expect(isSameTurnMessageRow(props(row, firstEntry), props(row, next))).toBe(true);
        expect(isSameTurnMessageRow(props(rowFor('a1'), firstEntry), props(rowFor('a2'), next))).toBe(false);
        const other = entryOf([user('u9'), assistant('a1', [tool('a1', 't1')], 3), step2, step3]);
        expect(same('a1', other)).toBe(false);
    });
});
