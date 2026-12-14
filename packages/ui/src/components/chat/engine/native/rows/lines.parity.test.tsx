import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getDeviceInfo } from '@/lib/device';
import type { Part, AssistantMessage } from '@/lib/opencode/model';
import type { ChatMessageEntry, TurnRecord } from '../../../lib/turns/types';
import { installDom } from '../testing/dom';
import type { NativeContext } from '../types';

const dom = installDom();

const { I18nProvider, useI18n } = await import('@/lib/i18n');
const { projectTurnRecords } = await import('../../../lib/turns/projectTurnRecords');
const { EarlierLinesView, GroupLineView, TurnLineView } = await import('./lines');
const { IslandHub } = await import('../islandHub');
const { parityHtml } = await import('../testing/parity');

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

    test('a collapsed subagent wake line reads the child session agent when report metadata omits it', () => {
        const wakeEntry: ChatMessageEntry = {
            info: {
                id: 'w1',
                role: 'synthetic',
                sessionID: 'session',
                time: { created: 10 },
                text: '<subagent sessionID="ses_child" state="completed">\nDone\n</subagent>',
                description: 'Check cursor',
                metadata: { source: 'subagent', childID: 'ses_child', state: 'completed' },
            },
            parts: [],
        };
        const turn = turnOf([wakeEntry, assistant('a1', [text('t1', 'Noted.')])]);
        const base = context();
        const view = new TurnLineView({ turn, wake: true, open: false, unread: false, onToggle: () => {} }, base);
        expect(view.element.textContent).toContain('Subagent finished: Check cursor');
        const withChild: NativeContext = {
            ...base,
            notices: {
                session: (id: string) => (id === 'ses_child' ? { title: 'Check cursor', created: 10, agent: 'reviewer' } : undefined),
                surface: 'default',
                mobile: false,
                hasPairedMachines: false,
                open: () => {},
                revert: () => {},
                fork: () => {},
            },
        };
        view.update({ turn, wake: true, open: false, unread: false, onToggle: () => {} }, withChild);
        expect(view.element.textContent).toContain('Subagent finished: reviewer · Check cursor');
    });
});
