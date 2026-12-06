import { expect, test } from 'bun:test';
import type { Part } from '@/lib/opencode/model';
import type { ActivityDisplay } from '@/lib/activityDisplay';
import { projectTurnRecords } from './projectTurnRecords';
import { buildTimelineRows } from './timelineRows';
import type { ChatMessageEntry } from './types';

const base = { sessionID: 's', agent: 'build', modelID: 'm', providerID: 'p' };
const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
const text = (messageID: string, value: string): Part => ({ type: 'text', id: `${messageID}-text`, text: value, sessionID: 's', messageID, time: { start: 1, end: 2 } });

const step = (id: string): ChatMessageEntry => ({
    info: { ...base, id, role: 'assistant', finish: 'tool-calls', time: { created: 2, completed: 3 }, cost: 0, tokens },
    parts: [
        text(id, `Note ${id}`),
        { type: 'tool', id: `${id}-call`, tool: 'shell', callID: id, sessionID: 's', messageID: id, state: { status: 'completed', input: {}, output: '', metadata: {}, time: { start: 1, end: 2 } } },
    ],
});

const answer: ChatMessageEntry = {
    info: { ...base, id: 'answer', role: 'assistant', finish: 'stop', time: { created: 4, completed: 5 }, cost: 0, tokens },
    parts: [text('answer', 'Done.')],
};

const rowsOf = (steps: number, options: { isLastTurn?: boolean; expansion?: boolean; answered?: boolean; display?: ActivityDisplay } = {}) => {
    const user: ChatMessageEntry = {
        info: { ...base, id: 'u', role: 'user', time: { created: 1 } },
        parts: [{ type: 'text', id: 'u-text', text: 'Go', sessionID: 's', messageID: 'u' }],
    };
    const messages = [user, ...Array.from({ length: steps }, (_, index) => step(`m${index}`)), ...(options.answered === false ? [] : [answer])];
    const [turn] = projectTurnRecords(messages, { showTurnChangedFiles: false }).turns;
    const rows = buildTimelineRows([{ kind: 'turn', key: 'turn:u', turn, isLastTurn: options.isLastTurn ?? true }], {
        working: options.answered === false,
        showReasoningTraces: true,
        expandedTurns: new Map(options.expansion === undefined ? [] : [['u', options.expansion]]),
        activityDisplay: options.display,
    }, []);
    return rows.map((row) => (row.kind === 'turn-message' ? row.messageId : row.kind));
};

test('a running turn lists all its work under its header while it has six items or fewer', () => {
    expect(rowsOf(3, { answered: false })).toEqual(['turn-head', 'turn-fold', 'm0', 'm0', 'm1', 'm1', 'm2', 'turn-group', 'm2']);
});

test('a running turn keeps its latest six items behind a header once more exist', () => {
    expect(rowsOf(5, { answered: false })).toEqual(['turn-head', 'turn-fold', 'm2', 'm2', 'm3', 'm3', 'm4', 'turn-group', 'm4']);
});

test('an answered turn shows its header and its answer, last or not', () => {
    expect(rowsOf(5)).toEqual(['turn-head', 'turn-fold', 'answer']);
    expect(rowsOf(5, { isLastTurn: false })).toEqual(['turn-head', 'turn-fold', 'answer']);
});

test('an opened header lists every item, a closed one none', () => {
    expect(rowsOf(5, { expansion: true }).filter((row) => row !== 'turn-head' && row !== 'turn-fold' && row !== 'answer')).toHaveLength(10);
    expect(rowsOf(3, { expansion: false })).toEqual(['turn-head', 'turn-fold', 'answer']);
});

test('a deep-opened turn draws the calls of its groups, a plainly opened one their lines', () => {
    const call = (id: string): ChatMessageEntry => ({ ...step(id), parts: step(id).parts.filter((part) => part.type === 'tool') });
    const user: ChatMessageEntry = {
        info: { ...base, id: 'u', role: 'user', time: { created: 1 } },
        parts: [{ type: 'text', id: 'u-text', text: 'Go', sessionID: 's', messageID: 'u' }],
    };
    const [turn] = projectTurnRecords([user, call('a'), call('b'), step('c'), answer], { showTurnChangedFiles: false }).turns;
    const kinds = (expandedTurns: Map<string, boolean>) => buildTimelineRows([{ kind: 'turn', key: 'turn:u', turn, isLastTurn: false }], {
        working: false, showReasoningTraces: true, expandedTurns,
    }, []).map((row) => (row.kind === 'turn-message' ? row.messageId : row.kind));
    expect(kinds(new Map([['u', true]]))).toEqual(['turn-head', 'turn-fold', 'turn-group', 'c', 'c', 'answer']);
    expect(kinds(new Map([['u', true], ['deep:u', true]]))).toEqual(['turn-head', 'turn-fold', 'turn-group', 'a', 'b', 'c', 'c', 'answer']);
});

test('the header of the last turn is live while the agent works with no final answer, and settles once the answer exists', () => {
    const foldOf = (answered: boolean) => {
        const user: ChatMessageEntry = {
            info: { ...base, id: 'u', role: 'user', time: { created: 1 } },
            parts: [{ type: 'text', id: 'u-text', text: 'Go', sessionID: 's', messageID: 'u' }],
        };
        const [turn] = projectTurnRecords([user, step('m0'), step('m1'), ...(answered ? [answer] : [])], { showTurnChangedFiles: false }).turns;
        return buildTimelineRows([{ kind: 'turn', key: 'turn:u', turn, isLastTurn: true }], {
            working: true, showReasoningTraces: true, expandedTurns: new Map(),
        }, []).find((row) => row.kind === 'turn-fold');
    };
    expect(foldOf(false)).toMatchObject({ kind: 'turn-fold', live: true });
    expect(foldOf(true)).toMatchObject({ kind: 'turn-fold', live: false });
});

test('Show notes keeps every note of an answered turn under its header and folds only the calls', () => {
    expect(rowsOf(5, { display: 'notes' })).toEqual(['turn-head', 'turn-fold', 'm0', 'm1', 'm2', 'm3', 'm4', 'answer']);
});

test('Show notes keeps the notes the six-item window of a running turn would drop', () => {
    expect(rowsOf(8, { answered: false })).toEqual(['turn-head', 'turn-fold', 'm5', 'm5', 'm6', 'm6', 'm7', 'turn-group', 'm7']);
    expect(rowsOf(8, { answered: false, display: 'notes' })).toEqual([
        'turn-head', 'turn-fold', 'm0', 'm1', 'm2', 'm2', 'm3', 'm3', 'm4', 'm4', 'm5', 'm5', 'm6', 'm6', 'm7', 'turn-group', 'm7',
    ]);
});

test('Expanded opens every turn and group until the reader closes it', () => {
    expect(rowsOf(3, { display: 'expanded' })).toEqual(['turn-head', 'turn-fold', 'm0', 'm0', 'm1', 'm1', 'm2', 'm2', 'answer']);
    expect(rowsOf(3, { display: 'expanded', expansion: false })).toEqual(['turn-head', 'turn-fold', 'answer']);
    const call = (id: string): ChatMessageEntry => ({ ...step(id), parts: step(id).parts.filter((part) => part.type === 'tool') });
    const user: ChatMessageEntry = {
        info: { ...base, id: 'u', role: 'user', time: { created: 1 } },
        parts: [{ type: 'text', id: 'u-text', text: 'Go', sessionID: 's', messageID: 'u' }],
    };
    const [turn] = projectTurnRecords([user, call('a'), call('b'), answer], { showTurnChangedFiles: false }).turns;
    const kinds = (expandedTurns: Map<string, boolean>) => buildTimelineRows([{ kind: 'turn', key: 'turn:u', turn, isLastTurn: false }], {
        working: false, showReasoningTraces: true, expandedTurns, activityDisplay: 'expanded',
    }, []).map((row) => (row.kind === 'turn-message' ? row.messageId : row.kind));
    expect(kinds(new Map())).toEqual(['turn-head', 'turn-fold', 'turn-group', 'a', 'b', 'answer']);
    expect(kinds(new Map([['group:a-call', false]]))).toEqual(['turn-head', 'turn-fold', 'turn-group', 'answer']);
});

test('the fold row says whether the turn is open, so a click on it knows which way to go', () => {
    const foldOf = (display: ActivityDisplay, expansion?: boolean) => {
        const user: ChatMessageEntry = {
            info: { ...base, id: 'u', role: 'user', time: { created: 1 } },
            parts: [{ type: 'text', id: 'u-text', text: 'Go', sessionID: 's', messageID: 'u' }],
        };
        const [turn] = projectTurnRecords([user, step('m0'), step('m1'), answer], { showTurnChangedFiles: false }).turns;
        return buildTimelineRows([{ kind: 'turn', key: 'turn:u', turn, isLastTurn: true }], {
            working: false, showReasoningTraces: true, activityDisplay: display,
            expandedTurns: new Map(expansion === undefined ? [] : [['u', expansion]]),
        }, []).find((row) => row.kind === 'turn-fold');
    };
    expect(foldOf('compact')).toMatchObject({ open: false });
    expect(foldOf('compact', true)).toMatchObject({ open: true });
    expect(foldOf('expanded')).toMatchObject({ open: true });
    expect(foldOf('expanded', false)).toMatchObject({ open: false });
});

test('Show notes keeps a held turn on the call rows the reader is in', () => {
    const user: ChatMessageEntry = {
        info: { ...base, id: 'u', role: 'user', time: { created: 1 } },
        parts: [{ type: 'text', id: 'u-text', text: 'Go', sessionID: 's', messageID: 'u' }],
    };
    const build = (steps: number, previous: ReturnType<typeof buildTimelineRows>) => {
        const [turn] = projectTurnRecords([user, ...Array.from({ length: steps }, (_, index) => step(`m${index}`))], { showTurnChangedFiles: false }).turns;
        return buildTimelineRows([{ kind: 'turn', key: 'turn:u', turn, isLastTurn: true }], {
            working: true, showReasoningTraces: true, expandedTurns: new Map(), activityDisplay: 'notes', isTurnHeld: () => true,
        }, previous);
    };
    const first = build(8, []);
    const calls = (rows: ReturnType<typeof buildTimelineRows>) => rows.flatMap((row) => (row.kind === 'turn-message' && row.key.includes('-call') ? [row.messageId] : []));
    expect(calls(first)).toEqual(['m2', 'm3', 'm4', 'm5', 'm6', 'm7']);
    expect(calls(build(9, first))).toEqual(['m2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']);
});

test('Show notes sets the answer apart from the note right above it', () => {
    const marked = (display: ActivityDisplay) => {
        const user: ChatMessageEntry = {
            info: { ...base, id: 'u', role: 'user', time: { created: 1 } },
            parts: [{ type: 'text', id: 'u-text', text: 'Go', sessionID: 's', messageID: 'u' }],
        };
        const [turn] = projectTurnRecords([user, step('m0'), step('m1'), step('m2'), answer], { showTurnChangedFiles: false }).turns;
        return buildTimelineRows([{ kind: 'turn', key: 'turn:u', turn, isLastTurn: true }], {
            working: false, showReasoningTraces: true, expandedTurns: new Map(), activityDisplay: display,
        }, []).flatMap((row) => (row.kind === 'turn-message' && row.beforeAnswer ? [row.messageId] : []));
    };
    expect(marked('notes')).toEqual(['m2']);
    expect(marked('compact')).toEqual([]);
    expect(marked('expanded')).toEqual([]);
});
