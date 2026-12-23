import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getDeviceInfo } from '@/lib/device';
import type { Part, AssistantMessage } from '@/lib/opencode/model';
import type { ChatMessageEntry, TurnRecord } from '../../../lib/turns/types';
import { installDom } from '../testing/dom';
import type { NativeContext } from '../types';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import type { RenderRow } from '../../../timeline/types';
import { createLiveTailStore } from '../../../timeline/liveTailStore';

const dom = installDom();

const { I18nProvider, useI18n } = await import('@/lib/i18n');
const { projectTurnRecords } = await import('../../../lib/turns/projectTurnRecords');
const { EarlierLinesView, GroupLineView, TurnLineView } = await import('./lines');
const { IslandHub } = await import('../islandHub');
const { parityHtml } = await import('../testing/parity');
const { RowView } = await import('./rowView');

let root: Root;
const host = document.createElement('div');
let i18n: ReturnType<typeof useI18n> | null = null;
const Capture = () => {
    i18n = useI18n();
    return null;
};
const originalTimeZone = process.env.TZ;

beforeAll(async () => {
    process.env.TZ = 'UTC';
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<I18nProvider><Capture /></I18nProvider>));
});
afterAll(async () => {
    if (originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimeZone;
    await act(async () => root.unmount());
    await dom.restore();
});

const context = (): NativeContext => {
    if (!i18n) throw new Error('The i18n value was not captured');
    return {
        islands: new IslandHub(),
        i18n,
        device: getDeviceInfo(),
        directory: '/project',
        sessionId: 'session',
        agents: [],
        settings: { timeFormatPreference: 'auto' },
    };
};

const fixture = (name: string): string => {
    const url = new URL(`./__fixtures__/lines.parity/${name}.html`, import.meta.url);
    return readFileSync(url, 'utf8').replace(/^<!-- oracle: [^\n]+ -->\r?\n/, '').replaceAll('\r\n', '\n').trimEnd();
};

const lineHtml = (element: HTMLElement): string => {
    const container = document.createElement('div');
    container.append(element);
    return parityHtml(container);
};

const user = (id: string, text: string): ChatMessageEntry => ({
    info: { id, sessionID: 'session', role: 'user', time: { created: 1 } },
    parts: [{ type: 'text', id: `${id}-text`, text, sessionID: 'session', messageID: id }],
});
const assistantInfo = (id: string): AssistantMessage => ({
    id, sessionID: 'session', role: 'assistant', time: { created: 2, completed: 3 }, modelID: 'model', providerID: 'provider',
    agent: 'build', cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
const assistant = (id: string, parts: Part[]): ChatMessageEntry => ({ info: assistantInfo(id), parts });
const failedAssistant = (id: string, parts: Part[]): ChatMessageEntry => {
    const info = assistantInfo(id);
    info.error = { type: 'api', message: 'boom' };
    return { info, parts };
};
const completedTool = (id: string, name: string, input: Record<string, string>, metadata: Record<string, never> = {}): Part => ({
    type: 'tool', tool: name, id, callID: id, sessionID: 'session', messageID: 'a1',
    state: { status: 'completed', input, output: 'ok', metadata, time: { start: 1, end: 2 } },
});
const runningTool = (id: string, name: string, input: Record<string, string>): Part => ({
    type: 'tool', tool: name, id, callID: id, sessionID: 'session', messageID: 'a1',
    state: { status: 'running', input, time: { start: 1 } },
});
const text = (id: string, value: string): Part => ({ type: 'text', id, text: value, sessionID: 'session', messageID: 'a1' });
const editTool: Part = {
    type: 'tool', tool: 'edit', id: 'e1', callID: 'e1', sessionID: 'session', messageID: 'a1',
    state: { status: 'completed', input: { filePath: '/project/a.ts' }, output: 'ok', metadata: { filediff: { file: '/project/a.ts', additions: 3, deletions: 1 } }, time: { start: 1, end: 2 } },
};
const turnOf = (messages: ChatMessageEntry[]): TurnRecord => projectTurnRecords(messages).turns[0];

describe('native fold lines match the React lines', () => {
    test('clicking a nested line closes its own parent after a row is reused', () => {
        const turn = turnOf([user('u1', 'Run commands'), assistant('a1', [completedTool('c1', 'bash', { command: 'pwd' })])]);
        const entry = { kind: 'turn' as const, key: 'turn:u1', turn, isLastTurn: true };
        const calls: string[] = [];
        const env: TimelineRowContextValue = {
            turnExpansion: new Map(),
            onToggleTurnActivity: (key, options) => { if (options?.open === false) calls.push(key); },
            shouldAnimateUserMessage: () => false,
            onUserAnimationConsumed: () => {},
            streamingTailKey: null,
            liveTail: createLiveTailStore(),
            sessionIsWorking: false,
            activeStreamingMessageId: null,
            activeStreamingPhase: null,
        };
        const row: RenderRow = {
            kind: 'turn-fold', key: 'fold:u1', entry, depth: 2, lineKeys: ['line:u1', 'group:c1'],
            gapBelow: false, sessionPrompt: false, live: false,
        };
        const element = document.createElement('div');
        const view = new RowView(element, row, env, context());
        const targets = element.querySelectorAll<HTMLElement>('.pointer-events-auto');
        expect(targets).toHaveLength(2);
        targets[0]!.click();
        targets[1]!.click();
        view.update({ ...row, lineKeys: ['line:u2', 'group:c2'] }, env, context());
        targets[1]!.click();
        expect(calls).toEqual(['line:u1', 'group:c1', 'group:c2']);
        view.dispose();
    });

    test('a superseded turn line, closed and open, read and unread', () => {
        const turn = turnOf([user('u1', 'Fix the retry'), assistant('a1', [text('t1', 'Done: the retry stops on abort.')])]);
        for (const [open, unread] of [[false, false], [true, false], [false, true]] as const) {
            const view = new TurnLineView({ turn, wake: false, open, unread, onToggle: () => {} }, context());
            expect(parityHtml(view.element)).toBe(fixture(open ? 'superseded-open' : unread ? 'superseded-unread' : 'superseded-closed'));
        }
    });

    test('a failed answer tints the icon', () => {
        const turn = turnOf([user('u1', 'Fix the retry'), failedAssistant('a1', [text('t1', 'Half done')])]);
        const view = new TurnLineView({ turn, wake: false, open: false, unread: false, onToggle: () => {} }, context());
        expect(parityHtml(view.element)).toBe(fixture('failed-answer'));
    });

    test('a group line with file changes and commands', () => {
        const parts = [
            editTool,
            completedTool('b1', 'bash', { command: 'git status' }),
            completedTool('r1', 'read', { filePath: '/project/b.ts' }),
        ];
        const turn = turnOf([user('u1', 'Go'), assistant('a1', parts)]);
        for (const open of [false, true]) {
            const view = new GroupLineView({ turn, parts, open, onToggle: () => {}, more: null }, context());
            expect(lineHtml(view.element)).toBe(fixture(open ? 'changes-and-commands-open' : 'changes-and-commands-closed'));
        }
    });

    test('a group of reads only', () => {
        const parts = [completedTool('r1', 'read', { filePath: '/project/b.ts' }), runningTool('g1', 'grep', { pattern: 'retry' })];
        const turn = turnOf([user('u1', 'Look'), assistant('a1', parts)]);
        const view = new GroupLineView({ turn, parts, open: false, onToggle: () => {}, more: null }, context());
        expect(lineHtml(view.element)).toBe(fixture('reads-only'));
    });

    test('the earlier answers fold', () => {
        const view = new EarlierLinesView({ count: 3, open: false, onToggle: () => {} }, context());
        expect(lineHtml(view.element)).toBe(fixture('earlier-answers'));
    });

    test('opening dispatches the row-expand intent before the toggle; closing does not', () => {
        const order: string[] = [];
        const view = new EarlierLinesView({ count: 2, open: false, onToggle: () => order.push('toggle') }, context());
        document.body.append(view.element);
        view.element.addEventListener('openchamber:row-expand', () => order.push('expand'));
        view.element.querySelector('button')?.click();
        view.update({ count: 2, open: true, onToggle: () => order.push('toggle') }, context());
        view.element.querySelector('button')?.click();
        expect(order).toEqual(['expand', 'toggle', 'toggle']);
        view.element.remove();
    });
});
