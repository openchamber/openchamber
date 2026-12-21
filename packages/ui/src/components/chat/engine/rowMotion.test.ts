import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { projectTurnRecords } from '../lib/turns/projectTurnRecords';
import type { TimelineEntry } from '../lib/turns/timelineEntries';
import type { TimelineRow } from '../lib/turns/timelineRows';
import type { ChatMessageEntry } from '../lib/turns/types';
import { installDom, type TestDom } from './native/testing/dom';

type TurnEntry = Extract<TimelineEntry, { kind: 'turn' }>;

let dom: TestDom;
let motionModule: typeof import('./rowMotion');

beforeAll(async () => {
    dom = installDom();
    motionModule = await import('./rowMotion');
});

afterAll(async () => {
    await dom.restore();
});

type TestSlot = { key: string; row: TimelineRow; carrier: HTMLDivElement; node: HTMLDivElement; built: boolean; height: number; sticky: boolean };

const turnFields = () => {
    const prompt: ChatMessageEntry = { info: { id: 'u1', sessionID: 's', role: 'user', time: { created: 1 } }, parts: [] };
    const { turns } = projectTurnRecords([prompt]);
    const entry: TurnEntry = { kind: 'turn', key: 'turn:u1', turn: turns[0], isLastTurn: true };
    return { entry, gapBelow: false, sessionPrompt: false, depth: 0 };
};

const rowOf = (key: string, kind: TimelineRow['kind']): TimelineRow => {
    const fields = turnFields();
    if (kind === 'turn-head') return { ...fields, kind, key };
    if (kind === 'turn-fold') return { ...fields, kind, key, live: false };
    if (kind === 'turn-line') return { ...fields, kind, key, open: false, unread: false, wake: false, groups: [] };
    if (kind === 'turn-group') return { ...fields, kind, key, parts: [], messageIds: [], open: true, preview: false, more: null };
    return { ...fields, kind: 'turn-message', key, messageId: 'a1', slice: null };
};

const slot = (key: string, kind: TimelineRow['kind'] = 'turn-message'): TestSlot => {
    const carrier = document.createElement('div');
    const node = document.createElement('div');
    carrier.append(node);
    return { key, row: rowOf(key, kind), carrier, node, built: true, height: 30, sticky: false };
};

const planner = () => {
    const destroyed: string[] = [];
    const motions = new motionModule.RowMotions<TestSlot>({
        viewport: () => ({ top: 0, bottom: 800 }),
        destroy: (removed) => destroyed.push(removed.key),
        replace: () => {},
    });
    return { motions, destroyed };
};

const change = (previous: TestSlot[], next: TestSlot[], live = true, revived: TestSlot[] = []) => {
    const before = new Set([...previous, ...revived]);
    const listed = new Set(next);
    return { previous, next, fresh: new Set(next.filter((item) => !before.has(item))), removed: previous.filter((item) => !listed.has(item)), live };
};

const moving = (item: TestSlot) => item.carrier.hasAttribute('data-height-motion');

describe('RowMotions', () => {
    test('a row that arrives grows from nothing, at the end as well as with rows below it', () => {
        const { motions } = planner();
        const [head, step, middle, end] = [slot('head', 'turn-head'), slot('a'), slot('m'), slot('b')];
        motions.plan(change([head, step], [head, step, end]));
        expect(moving(end)).toBe(true);
        expect(end.carrier.style.height).toBe('0px');
        expect(motions.holds(end)).toBe(true);
        motions.finishAll();
        motions.plan(change([head, step, end], [head, step, middle, end]));
        expect(moving(middle)).toBe(true);
        expect(middle.carrier.style.height).toBe('0px');
        expect(motions.holds(middle)).toBe(true);
    });

    test('a row leaving as another arrives at the end shrinks while the new one grows, so the end holds still', () => {
        const { motions } = planner();
        const [head, old, kept, arrived] = [slot('head', 'turn-head'), slot('old'), slot('kept'), slot('arrived')];
        motions.plan(change([head, old, kept], [head, kept, arrived]));
        expect(moving(old)).toBe(true);
        expect(old.carrier.style.height).toBe('30px');
        expect(moving(arrived)).toBe(true);
        expect(arrived.carrier.style.height).toBe('0px');
    });

    test('a full preview replaces entire steps in place even when the last step started empty', () => {
        const { motions } = planner();
        const group = slot('group', 'turn-group');
        const old = slot('old');
        const incoming = slot('incoming');
        if (group.row.kind !== 'turn-group' || old.row.kind !== 'turn-message' || incoming.row.kind !== 'turn-message') throw new Error('Expected grouped steps');
        old.row = { ...old.row, previewGroup: group.key };
        motions.plan(change([group, old], [group, old, incoming]));
        expect(moving(incoming)).toBe(true);
        group.row = { ...group.row, preview: true, more: { hidden: 1, open: false } };
        incoming.row = { ...incoming.row, previewGroup: group.key, rollingPreview: true };
        const kept = motions.plan(change([group, old, incoming], [group, incoming]));
        expect(kept.has(old)).toBe(false);
        expect(moving(incoming)).toBe(false);
        expect(moving(old)).toBe(false);
    });

    test('a built prompt whose cards arrive later moves from the height it had, once', () => {
        const { motions } = planner();
        const head = slot('head', 'turn-head');
        document.body.append(head.carrier);
        motions.plan(change([head], [head]), new Map([[head, 40]]));
        expect(moving(head)).toBe(true);
        expect(head.carrier.style.height).toBe('40px');
        expect(motions.holds(head)).toBe(true);
        motions.plan(change([head], [head]), new Map([[head, 10]]));
        expect(head.carrier.style.height).toBe('40px');
        motions.finishAll();
        head.carrier.remove();
    });

    test('confirming a comment as the reply arrives transfers the gap without moving the prompt twice', () => {
        const { motions } = planner();
        const head = slot('head', 'turn-head');
        const reply = slot('reply');
        if (reply.row.kind !== 'turn-message') throw new Error('Expected a reply');
        reply.row = { ...reply.row, gapBelow: true };
        const wrapper = document.createElement('div');
        wrapper.dataset.rowKey = reply.key;
        wrapper.style.paddingBottom = '8px';
        reply.node.append(wrapper);
        Object.defineProperty(head.node, 'offsetHeight', { value: 169 });
        document.body.append(head.carrier, reply.carrier);
        motions.plan(change([head], [head, reply]), new Map([[head, 177]]));
        expect(moving(head)).toBe(false);
        expect(reply.carrier.style.height).toBe('8px');
        motions.finishAll();
        head.carrier.remove();
        reply.carrier.remove();
    });

    test('a prepend, a list not shown, a line and the turn header click do not move', () => {
        const prepended = slot('older');
        const { motions } = planner();
        const [head, step] = [slot('head', 'turn-head'), slot('a')];
        motions.plan(change([head, step], [prepended, head, step]));
        expect(moving(prepended)).toBe(false);
        const hidden = slot('b');
        motions.plan(change([head, step], [head, hidden, step], false));
        expect(moving(hidden)).toBe(false);
        const line = slot('line:t1', 'turn-line');
        motions.plan(change([head, step], [head, line, step]));
        expect(moving(line)).toBe(false);
        const clicked = slot('c');
        motions.intend({ kind: 'still' });
        motions.plan(change([head, step], [head, clicked, step]));
        expect(moving(clicked)).toBe(false);
    });

    test('a closing fold keeps its rows mounted in one clipped box under its header', () => {
        const { motions, destroyed } = planner();
        const [header, first, second, after] = [slot('group:g', 'turn-group'), slot('x'), slot('y'), slot('z')];
        motions.intend({ kind: 'fold', headerKey: header.key, play: true });
        const kept = motions.plan(change([header, first, second, after], [header, after]));
        expect([...kept].map((item) => item.key)).toEqual(['x', 'y']);
        const nodes = motions.arrange([header, after]);
        expect(nodes.length).toBe(3);
        const wrapper = nodes[1];
        expect(wrapper.hasAttribute('data-row-motion')).toBe(true);
        expect(wrapper.style.height).toBe('60px');
        expect([...wrapper.children].every((child, index) => child === [first, second][index].carrier)).toBe(true);
        expect(destroyed).toEqual([]);
    });

    test('a fold opened again while it closes reverses instead of starting over', () => {
        const { motions } = planner();
        const [header, first, second, after] = [slot('group:g', 'turn-group'), slot('x'), slot('y'), slot('z')];
        if (header.row.kind !== 'turn-group' || first.row.kind !== 'turn-message') throw new Error('Expected a group and step');
        first.row = { ...first.row, previewGroup: header.key, rollingPreview: true };
        motions.intend({ kind: 'fold', headerKey: header.key, play: true });
        motions.plan(change([header, first, second, after], [header, after]));
        const wrapper = motions.arrange([header, after])[1];
        header.row = { ...header.row, preview: true, more: { hidden: 2, open: false } };
        motions.intend({ kind: 'fold', headerKey: header.key, play: true });
        const kept = motions.plan(change([header, after], [header, first, second, after], true, [first, second]));
        expect(kept.size).toBe(0);
        expect(wrapper.style.height).toBe('60px');
        motions.plan(change([header, first, second, after], [header, first, second, after]));
        expect(motions.arrange([header, first, second, after])[1] === wrapper).toBe(true);
    });

    test('a fold whose header is above the reader closes at once', () => {
        const { motions } = planner();
        const [header, first, after] = [slot('fold:t1', 'turn-fold'), slot('x'), slot('z')];
        motions.intend({ kind: 'fold', headerKey: header.key, play: false });
        const kept = motions.plan(change([header, first, after], [header, after]));
        expect(kept.size).toBe(0);
        expect(motions.moving()).toBe(false);
    });
});
