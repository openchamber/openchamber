import { expect, test } from 'bun:test';
import type { Part } from '@/lib/opencode/model';
import { projectTurnRecords } from './projectTurnRecords';
import { buildTimelineRows, groupAllKey, type TimelineRow } from './timelineRows';
import type { ChatMessageEntry } from './types';

const base = { sessionID: 's', agent: 'build', modelID: 'm', providerID: 'p' };
const step = (id: string, thought = 'Thinking'): ChatMessageEntry => {
    const parts: Part[] = [
        { type: 'reasoning', id: `${id}-think`, text: thought, sessionID: 's', messageID: id, time: thought ? { start: 1, end: 2 } : { start: 1 } },
        { type: 'tool', id: `${id}-call`, tool: 'shell', callID: id, sessionID: 's', messageID: id, state: { status: 'completed', input: {}, output: '', metadata: {}, time: { start: 1, end: 2 } } },
    ];
    return { info: { ...base, id, role: 'assistant', finish: 'tool-calls', time: { created: 2, completed: 3 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } }, parts };
};

const rowsOf = (steps: number, options: { blankFirst?: boolean; expansion?: Array<[string, boolean]>; working?: boolean } = {}) => {
    const user: ChatMessageEntry = {
        info: { ...base, id: 'u', role: 'user', time: { created: 1 } },
        parts: [{ type: 'text', id: 'u-text', text: 'Go', sessionID: 's', messageID: 'u' }],
    };
    const [turn] = projectTurnRecords([user, ...Array.from({ length: steps }, (_, index) => step(`m${index}`, options.blankFirst && index === steps - 1 ? '' : 'Thinking'))], { showTurnChangedFiles: false }).turns;
    return buildTimelineRows([{ kind: 'turn', key: 'turn:u', turn, isLastTurn: true }], {
        working: options.working ?? true, showReasoningTraces: true, expandedTurns: new Map(options.expansion ?? []),
    }, []);
};

const GROUP = 'group:m0-think';

/** What the reader sees of the running group: its header, the show-more row, and the first part each drawn step row starts at. */
const groupView = (rows: TimelineRow[]) => {
    const header = rows.find((row) => row.kind === 'turn-group');
    const more = rows.find((row) => row.kind === 'group-more');
    return {
        open: header?.kind === 'turn-group' ? header.open : undefined,
        more: more?.kind === 'group-more' ? (more.open ? 'Show less' : `Show ${more.hidden} earlier`) : null,
        steps: rows.flatMap((row) => (row.kind === 'turn-message' && row.depth > 0 ? [row.slice?.from?.partId ?? row.key] : [])),
    };
};

const PREVIEW = ['m2-call', 'step:m3', 'step:m4', 'step:m5'];
const ALL = ['step:m0', 'step:m1', 'step:m2', 'step:m3', 'step:m4', 'step:m5'];

test('a running group draws its latest seven rows, cutting inside a step', () => {
    const steps = rowsOf(6).flatMap((row) => (row.kind === 'turn-message' ? [{ key: row.key, from: row.slice?.from?.partId }] : []));
    expect(steps).toEqual([
        { key: 'step:m2', from: 'm2-call' },
        { key: 'step:m3', from: undefined },
        { key: 'step:m4', from: undefined },
        { key: 'step:m5', from: undefined },
    ]);
});

test('a blank thought of a finished step takes no row', () => {
    const steps = rowsOf(8, { blankFirst: true }).flatMap((row) => (row.kind === 'turn-message' ? [row.slice?.from?.partId ?? row.key] : []));
    expect(steps).toEqual(['step:m4', 'step:m5', 'step:m6', 'm7-call']);
});

test('a running group is open on its preview and offers the rows it leaves out', () => {
    expect(groupView(rowsOf(6))).toEqual({ open: true, more: 'Show 5 earlier', steps: PREVIEW });
});

test('a running group that fits the preview offers nothing more', () => {
    expect(groupView(rowsOf(3))).toEqual({ open: true, more: null, steps: ['step:m0', 'step:m1', 'step:m2'] });
});

test('showing the earlier rows draws every row, and showing less returns to the preview', () => {
    expect(groupView(rowsOf(6, { expansion: [[groupAllKey(GROUP), true]] }))).toEqual({ open: true, more: 'Show less', steps: ALL });
    expect(groupView(rowsOf(6, { expansion: [[groupAllKey(GROUP), false]] }))).toEqual({ open: true, more: 'Show 5 earlier', steps: PREVIEW });
});

test('a running group the reader closed stays closed, and opens again the way it was', () => {
    expect(groupView(rowsOf(6, { expansion: [[GROUP, false]] }))).toEqual({ open: false, more: null, steps: [] });
    expect(groupView(rowsOf(6, { expansion: [[GROUP, false], [groupAllKey(GROUP), true]] }))).toEqual({ open: false, more: null, steps: [] });
    expect(groupView(rowsOf(6, { expansion: [[GROUP, true]] }))).toEqual({ open: true, more: 'Show 5 earlier', steps: PREVIEW });
    expect(groupView(rowsOf(6, { expansion: [[GROUP, true], [groupAllKey(GROUP), true]] }))).toEqual({ open: true, more: 'Show less', steps: ALL });
});

test('a group whose turn stopped running closes by default and keeps an open the reader chose', () => {
    expect(groupView(rowsOf(6, { working: false }))).toMatchObject({ open: false, more: null });
    expect(groupView(rowsOf(6, { working: false, expansion: [[GROUP, true]] }))).toEqual({ open: true, more: null, steps: ALL });
});
