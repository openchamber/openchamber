import { describe, expect, test } from 'bun:test';
import type { AssistantMessage, Part, TextPart, ToolPart } from '@/lib/opencode/model';
import { answerChunkCuts } from './answerChunks';
import { projectTurnRecords } from './projectTurnRecords';
import { buildTimelineRows, groupAllKey, type TimelineRowsOptions } from './timelineRows';
import type { TimelineEntry } from './timelineEntries';
import type { ChatMessageEntry } from './types';

const paragraph = (index: number) => `Paragraph ${index} explains one more step of the call sequence in plain words, long enough to wrap.\n\n`;
const longAnswer = Array.from({ length: 60 }, (_, index) => paragraph(index)).join('');

const textPart = (id: string, text: string, ended = true): TextPart => {
    const part: TextPart = { type: 'text', id, text, sessionID: 'session', messageID: 'message' };
    if (ended) part.time = { start: 1, end: 2 };
    return part;
};
const readPart: ToolPart = {
    type: 'tool', tool: 'read', id: 'read', callID: 'read', sessionID: 'session', messageID: 'step',
    state: { status: 'completed', input: { filePath: '/project/a.ts' }, output: 'code', metadata: {}, time: { start: 1, end: 2 } },
};

const assistant = (id: string, parts: Part[], finish?: AssistantMessage['finish']): ChatMessageEntry => {
    const info: AssistantMessage = {
        id, sessionID: 'session', role: 'assistant', time: { created: 2, completed: finish ? 3 : undefined },
        modelID: 'model', providerID: 'provider', agent: 'build',
        cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, finish,
    };
    return { info, parts };
};

const turnEntry = (messages: ChatMessageEntry[]): TimelineEntry => {
    const turn = projectTurnRecords([
        { info: { id: 'user', sessionID: 'session', role: 'user', time: { created: 1 } }, parts: [textPart('prompt', 'Explain')] },
        ...messages,
    ]).turns[0]!;
    return { kind: 'turn', key: `turn:${turn.turnId}`, turn, isLastTurn: true };
};

const summary: TimelineRowsOptions = { expandedTurns: new Map(), showReasoningTraces: true };

describe('answerChunkCuts', () => {
    test('leaves a short text whole', () => {
        expect(answerChunkCuts(textPart('final', paragraph(1).repeat(10)))).toEqual([]);
    });

    test('cuts a long text only where a paragraph starts, into pieces that join back', () => {
        const cuts = answerChunkCuts(textPart('final', longAnswer));
        expect(cuts.length).toBeGreaterThan(1);
        for (const cut of cuts) expect(longAnswer.slice(cut).startsWith('Paragraph ')).toBe(true);
        const pieces = [0, ...cuts].map((start, index) => longAnswer.slice(start, cuts[index]));
        expect(pieces.join('')).toBe(longAnswer);
    });

    test('never starts a piece at a list, a code block or a table', () => {
        const text = Array.from({ length: 40 }, (_, index) => `${paragraph(index)}- item ${index}\n- next\n\n\`\`\`ts\nconst a = ${index};\n\`\`\`\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n`).join('');
        const cuts = answerChunkCuts(textPart('final', text));
        expect(cuts.length).toBeGreaterThan(0);
        for (const cut of cuts) expect(text.slice(cut).startsWith('Paragraph ')).toBe(true);
    });

    test('leaves a text with footnotes or link definitions whole', () => {
        expect(answerChunkCuts(textPart('final', `${longAnswer}[^1]: The note.\n`))).toEqual([]);
        expect(answerChunkCuts(textPart('final', `${longAnswer}[docs]: https://example.com\n`))).toEqual([]);
    });

    test('never cuts inside a display equation that spans a blank line', () => {
        const text = `${'Lorem ipsum dolor sit amet. '.repeat(75)}\n\n\\[\nx\n\ny\n\\]\n\n${'Tail words here. '.repeat(75)}`;
        const cuts = answerChunkCuts(textPart('final', text));
        expect(cuts.length).toBeGreaterThan(0);
        for (const cut of cuts) expect(text.slice(cut).startsWith('Tail ')).toBe(true);
    });

    test('cuts each settled answer once, however many long answers the chat holds', () => {
        const answers = Array.from({ length: 65 }, (_, answer) => textPart(`final-${answer}`, `Answer ${answer}.\n\n${longAnswer}`));
        const first = answers.map((part) => answerChunkCuts(part));
        expect(first.every((cuts) => cuts.length > 0)).toBe(true);
        answers.forEach((part, index) => expect(answerChunkCuts(part)).toBe(first[index]));
    });

    test('cuts an answer again when its part holds another text', () => {
        const part = textPart('final', longAnswer);
        expect(answerChunkCuts(part)).toEqual([2080, 4170]);
        part.text = `Answer.\n\n${longAnswer}`;
        expect(answerChunkCuts(part)).toEqual([2089, 4179]);
    });
});

describe('buildTimelineRows', () => {
    test('draws a turn of one work item as its prompt row and a row per step, with no header', () => {
        const rows = buildTimelineRows([turnEntry([
            assistant('step', [readPart], 'tool-calls'),
            assistant('answer', [textPart('final', 'Done')], 'stop'),
        ])], summary, []);
        expect(rows.map((row) => row.key)).toEqual(['turn:user', 'step:step', 'step:answer']);
        expect(rows.map((row) => row.kind !== 'ungrouped' && row.gapBelow)).toEqual([false, false, true]);
    });

    test('a turn ending in a line has no gap before a prompt another session sent, drawn as a line too', () => {
        const entry = turnEntry([assistant('step', [textPart('empty', '')], 'stop')]);
        const next: ChatMessageEntry = { info: { id: 'prompted', sessionID: 'session', role: 'user', time: { created: 9 } }, parts: [textPart('asked', 'Check this')] };
        const withNext: TimelineEntry = entry.kind === 'turn' ? { ...entry, isLastTurn: false, nextEntryFirstMessage: next } : entry;
        const gapOf = (sessionPrompts: ReadonlySet<string>) => {
            const superseded = { plan: { superseded: new Map(), sessionPrompts, latestExchangeId: undefined, turnIds: [] }, folded: new Set<string>(), unreadSince: undefined };
            const last = buildTimelineRows([withNext], { ...summary, superseded }, []).at(-1);
            return last?.kind !== 'ungrouped' && last?.gapBelow;
        };
        expect(gapOf(new Set(['prompted']))).toBe(false);
        expect(gapOf(new Set())).toBe(true);
    });

    test('cuts a finished long answer into rows that name their slice', () => {
        const rows = buildTimelineRows([turnEntry([assistant('answer', [textPart('final', longAnswer)], 'stop')])], summary, []);
        expect(rows.map((row) => row.key)).toEqual(['turn:user', 'step:answer', 'step:answer:final:2080', 'step:answer:final:4170']);
        const slices = rows.flatMap((row) => (row.kind === 'turn-message' ? [row.slice] : []));
        expect(slices).toEqual([
            { to: { partId: 'final', offset: 2080 }, index: 0, count: 3 },
            { from: { partId: 'final', offset: 2080 }, to: { partId: 'final', offset: 4170 }, index: 1, count: 3 },
            { from: { partId: 'final', offset: 4170 }, index: 2, count: 3 },
        ]);
    });

    test('cuts a step that ran dozens of calls into rows of parts under its opened group, while it still runs', () => {
        const calls: Part[] = Array.from({ length: 30 }, (_, index) => ({ ...readPart, id: `read-${index}`, callID: `read-${index}` }));
        const rows = buildTimelineRows([turnEntry([assistant('step', calls)])], { ...summary, working: true, expandedTurns: new Map([['group:read-0', true], [groupAllKey('group:read-0'), true]]) }, []);
        expect(rows.map((row) => row.key)).toEqual(['turn:user', 'group:read-0', 'step:step', 'step:step:read-24:0']);
        expect(rows[2]?.kind === 'turn-message' && rows[2].slice).toEqual({ to: { partId: 'read-24', offset: 0 }, index: 0, count: 2 });
        expect(rows[2]?.kind === 'turn-message' && rows[2].lineKeys).toEqual(['group:read-0']);
        expect(rows[3]?.kind === 'turn-message' && rows[3].lineKeys).toEqual(['group:read-0']);
    });

    test('keeps an answer still being written in one row', () => {
        const rows = buildTimelineRows([turnEntry([assistant('answer', [textPart('final', longAnswer, false)])])], summary, []);
        expect(rows.map((row) => row.key)).toEqual(['turn:user', 'step:answer']);
    });

    test('an answered turn of several work items is its header and the answer, and its steps once opened', () => {
        const entry = turnEntry([
            assistant('step', [readPart, textPart('note', 'Reading')], 'tool-calls'),
            assistant('answer', [textPart('final', 'Done')], 'stop'),
        ]);
        const rows = buildTimelineRows([entry], summary, []);
        expect(rows.map((row) => row.key)).toEqual(['turn:user', 'fold:user', 'step:answer']);

        const opened = buildTimelineRows([entry], { ...summary, expandedTurns: new Map([['user', true]]) }, []);
        expect(opened.map((row) => row.key)).toEqual(['turn:user', 'fold:user', 'step:step', 'step:step:note:0', 'step:answer']);
    });

    test('a finished turn is walked once, and again when its steps open or notes are kept', () => {
        let reads = 0;
        const step = assistant('step', [readPart], 'tool-calls');
        const parts = step.parts;
        Object.defineProperty(step, 'parts', { get: () => { reads += 1; return parts; } });
        const entry = { ...turnEntry([step, assistant('final', [textPart('answer', 'Done')], 'stop')]), isLastTurn: false } as TimelineEntry;
        const first = buildTimelineRows([entry], summary, []);
        reads = 0;
        expect(buildTimelineRows([entry], { ...summary, working: true }, first)).toBe(first);
        expect(reads).toBe(0);

        const turnId = entry.kind === 'turn' ? entry.turn.turnId : '';
        const opened = { ...summary, expandedTurns: new Map([[turnId, true]]) };
        const fresh = buildTimelineRows([{ ...entry }], opened, []);
        expect(buildTimelineRows([entry], opened, first).map((row) => row.key)).toEqual(fresh.map((row) => row.key));
        reads = 0;
        buildTimelineRows([entry], { ...opened, keepNotes: true }, first);
        expect(reads).toBeGreaterThan(0);
    });

    test('keeps the row objects that did not change', () => {
        const entry = turnEntry([assistant('answer', [textPart('final', 'Done')], 'stop')]);
        const first = buildTimelineRows([entry], summary, []);
        expect(buildTimelineRows([entry], summary, first)).toBe(first);
        const opened = buildTimelineRows([entry], { ...summary, expandedTurns: new Map([['user', true]]) }, first);
        expect(opened[0]).toBe(first[0]);
    });
});
