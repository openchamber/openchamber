import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import type { TimelineListHandle } from '@/hooks/useChatTimelineScroll';
import type { AssistantMessage, Part, TextPart, ToolPart } from '@/lib/opencode/model';
import { MESSAGE_JUMP_GAP_PX, REPLY_START_GAP_PX } from '../lib/scroll/scrollGaps';
import { projectTurnRecords } from '../lib/turns/projectTurnRecords';
import { findReplyStartRows } from '../lib/turns/replyStarts';
import type { TimelineEntry } from '../lib/turns/timelineEntries';
import { buildTimelineRows, type TimelineRow } from '../lib/turns/timelineRows';
import type { ChatMessageEntry } from '../lib/turns/types';
import type { MessageListHandle } from './types';
import { useMessageListHandle } from './useMessageListHandle';
import { useTimelineRowIndexes } from './useTimelineRowIndexes';

const text = (messageID: string, id: string, value: string): TextPart => ({ type: 'text', id, text: value, sessionID: 's', messageID, time: { start: 1, end: 2 } });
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

const { turns } = projectTurnRecords([
    user('u1', 1),
    assistant('a1', 2, [text('a1', 'a1-text', 'One')]),
    user('u2', 10),
    // The step's first row draws only its call; its prose is in the next row.
    assistant('step', 11, [tool('step', 'step-tool'), text('step', 'step-text', 'Checking')], 'tool-calls'),
    assistant('a2', 12, [...Array.from({ length: 30 }, (_, index) => tool('a2', `a2-tool-${index}`)), text('a2', 'a2-text', 'Two')]),
    user('u3', 20),
    assistant('a3', 21, [text('a3', 'a3-text', 'Three')]),
]);
const entries: TimelineEntry[] = turns.map((turn, index) => ({ kind: 'turn', key: `turn:${turn.turnId}`, turn, isLastTurn: index === turns.length - 1 }));
const rows: TimelineRow[] = buildTimelineRows(entries, { expandedTurns: new Map(turns.map((turn) => [turn.turnId, true])), showReasoningTraces: false }, []);
const proseRows = new Set(findReplyStartRows(rows).map((start) => start.rowKey));

const VIEWPORT = 800;
const HEADER = 60;
const PROSE_OFFSET = 24;
const LANDING = HEADER + REPLY_START_GAP_PX;

// A list whose rows move on screen as it scrolls: every rectangle is its content position minus the scroll offset.
const createStage = () => {
    let scroll = 0;
    const heights = new Map<string, number>(rows.map((row) => [row.key, row.kind === 'turn-head' ? HEADER : row.kind === 'turn-message' ? 500 : 40]));
    const position = (key: string) => {
        let top = 0;
        for (const row of rows) {
            if (row.key === key) return top;
            top += heights.get(row.key) ?? 0;
        }
        throw new Error(`no row ${key}`);
    };
    const stub = (element: Element, top: () => number, height: () => number) => {
        element.getBoundingClientRect = () => new DOMRect(0, top() - scroll, 800, height());
    };
    const container = document.createElement('div');
    container.getBoundingClientRect = () => new DOMRect(0, 0, 800, VIEWPORT);
    Object.defineProperty(container, 'scrollTop', { configurable: true, get: () => scroll, set: (value: number) => { scroll = value; } });
    Object.defineProperty(container, 'scrollTo', { configurable: true, value: (options: ScrollToOptions) => { scroll = options.top ?? scroll; } });
    document.body.append(container);
    const nodes = new Map<string, HTMLElement>();
    const build = (key: string) => {
        const node = nodes.get(key);
        if (!node || node.parentElement?.hasAttribute('data-row-built')) return;
        node.parentElement?.setAttribute('data-row-built', '');
        const row = rows.find((candidate) => candidate.key === key);
        if (row?.kind === 'turn-head') {
            const header = document.createElement('div');
            header.setAttribute('data-turn-sticky-header', '');
            stub(header, () => position(key), () => HEADER);
            node.append(header);
        } else if (proseRows.has(key)) {
            const prose = document.createElement('div');
            prose.setAttribute('data-message-text-export-source', 'true');
            stub(prose, () => position(key) + PROSE_OFFSET, () => 100);
            node.append(prose);
        } else {
            node.append(document.createElement('div'));
        }
    };
    const release = (key: string) => {
        const node = nodes.get(key);
        node?.parentElement?.removeAttribute('data-row-built');
        node?.replaceChildren();
    };
    for (const row of rows) {
        const carrier = document.createElement('div');
        const node = document.createElement('div');
        node.setAttribute('data-list-row', row.key);
        stub(node, () => position(row.key), () => heights.get(row.key) ?? 0);
        carrier.append(node);
        container.append(carrier);
        nodes.set(row.key, node);
        build(row.key);
    }
    const sizeListeners = new Set<(value: number) => void>();
    const list: TimelineListHandle = {
        getState: () => ({
            data: rows,
            scroll,
            scrollLength: VIEWPORT,
            contentLength: rows.reduce((total, row) => total + (heights.get(row.key) ?? 0), 0),
            positionAtIndex: (index) => (rows[index] ? position(rows[index].key) : undefined),
            sizeAtIndex: (index) => (rows[index] ? heights.get(rows[index].key) : undefined),
            listen: (_type, callback) => {
                sizeListeners.add(callback);
                return () => { sizeListeners.delete(callback); };
            },
        }),
        getScrollableNode: () => container,
        nodeForKey: (key) => nodes.get(key) ?? null,
        scrollToEnd: () => {},
        scrollToOffset: ({ offset }) => { scroll = offset; },
        scrollToIndex: ({ index }) => {
            const row = rows[index];
            if (!row) return false;
            build(row.key);
            scroll = position(row.key);
            return true;
        },
    };
    return {
        container,
        list,
        build,
        release,
        scrollTo: (top: number) => { scroll = top; },
        rowTop: (key: string) => position(key),
        proseTop: (key: string) => position(key) + PROSE_OFFSET - scroll,
        grow: (key: string, by: number) => {
            heights.set(key, (heights.get(key) ?? 0) + by);
            for (const listener of sizeListeners) listener(0);
        },
    };
};

const rowOf = (messageId: string) => findReplyStartRows(rows).find((start) => start.messageId === messageId)?.rowKey ?? '';

describe('reply-start navigation', () => {
    let dom: Window;
    let root: Root;
    let frames: Map<number, FrameRequestCallback>;
    let previous: Array<readonly [string, PropertyDescriptor | undefined]>;
    const ref = React.createRef<MessageListHandle>();
    let stage: ReturnType<typeof createStage>;

    function Harness({ sessionKey }: { sessionKey: string }) {
        const listRef = React.useRef<TimelineListHandle | null>(stage.list);
        const indexes = useTimelineRowIndexes(rows, entries);
        useMessageListHandle(ref, { sessionKey, listRef, rows, indexes, expandTurnActivity: () => false, unreadReply: null });
        return null;
    }
    const render = (sessionKey = 'session') => act(async () => { root.render(<Harness sessionKey={sessionKey} />); });
    const flushFrames = (count = 40) => {
        for (let index = 0; index < count; index += 1) {
            const pending = [...frames.values()];
            frames.clear();
            for (const callback of pending) callback(0);
        }
    };
    const handle = () => {
        if (!ref.current) throw new Error('handle not mounted');
        return ref.current;
    };

    beforeEach(() => {
        dom = new Window({ url: 'https://app.test' });
        frames = new Map();
        let nextFrame = 0;
        const requestAnimationFrame = (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; };
        const cancelAnimationFrame = (id: number) => { frames.delete(id); };
        Object.assign(dom, { requestAnimationFrame, cancelAnimationFrame });
        const values = {
            window: dom, document: dom.document, DOMRect: dom.DOMRect, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node,
            requestAnimationFrame, cancelAnimationFrame, CSS: { escape: (value: string) => value }, IS_REACT_ACT_ENVIRONMENT: true,
        };
        previous = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
        for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
        stage = createStage();
        const host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        for (const [name, descriptor] of previous) {
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        }
        await dom.happyDOM.close();
    });

    test('lands each reply below its prompt row and steps back one reply per click', async () => {
        await render();
        stage.scrollTo(stage.rowTop(rowOf('a3')) + 200);

        const visited: string[] = [];
        for (let target = handle().findPreviousReplyStart(); target; target = handle().findPreviousReplyStart()) {
            visited.push(target);
            expect(handle().scrollToReplyStart(target)).toBe(true);
            flushFrames();
            expect(stage.proseTop(rowOf(target))).toBe(LANDING);
        }

        // The step's prose sits in its second row, the long answer's after thirty calls; both are reached.
        expect(visited).toEqual(['a3', 'a2', 'step', 'a1']);
    });

    test('the reply being read is the target, not one merely visible above the landing line', async () => {
        await render();
        // a2's prose is on screen below where a jump would land it, so the reply being read is the step before it.
        stage.scrollTo(stage.rowTop(rowOf('a2')) + PROSE_OFFSET - 300);
        expect(handle().findPreviousReplyStart()).toBe('step');
    });

    test('builds a released row, then corrects once its prompt row and an earlier row are measured', async () => {
        await render();
        stage.release(rowOf('a2'));
        stage.release('turn:u2');
        // a3 starts on screen below the landing line; a2, released above, is the reply being read.
        stage.scrollTo(stage.rowTop(rowOf('a3')) - 200);
        expect(handle().findPreviousReplyStart()).toBe('a2');

        expect(handle().scrollToReplyStart('a2')).toBe(true);
        // Its prompt row is still a shell, so the reply lands at the plain gap first.
        expect(stage.proseTop(rowOf('a2'))).toBe(MESSAGE_JUMP_GAP_PX);

        stage.build('turn:u2');
        stage.grow(rowOf('a1'), 150);
        flushFrames();
        expect(stage.proseTop(rowOf('a2'))).toBe(LANDING);
    });

    test('a wheel or a session change stops the correction', async () => {
        await render();
        stage.scrollTo(stage.rowTop(rowOf('a3')) + 200);
        handle().scrollToReplyStart('a3');
        stage.container.dispatchEvent(new window.Event('wheel'));
        stage.grow(rowOf('a1'), 150);
        flushFrames();
        expect(stage.proseTop(rowOf('a3'))).toBe(LANDING + 150);

        handle().scrollToReplyStart('a3');
        await render('another-session');
        stage.grow(rowOf('a1'), 150);
        flushFrames();
        expect(stage.proseTop(rowOf('a3'))).toBe(LANDING + 150);
    });
});
