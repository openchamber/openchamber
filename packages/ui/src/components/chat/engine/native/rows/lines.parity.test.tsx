import React, { act } from 'react';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
    window: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement,
    Element: browser.Element, Node: browser.Node, Text: browser.Text, SVGElement: browser.SVGElement,
    Event: browser.Event, MouseEvent: browser.MouseEvent, CustomEvent: browser.CustomEvent,
    MutationObserver: browser.MutationObserver, localStorage: browser.localStorage, getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });

const { I18nProvider, useI18n } = await import('@/lib/i18n');
const { projectTurnRecords } = await import('../../../lib/turns/projectTurnRecords');
const { FoldLine } = await import('../../../components/FoldLine');
const { TurnLine } = await import('../../../components/TurnLine');
const { ActivityGroupLine } = await import('../../../components/ActivityGroupLine');
const { EarlierLinesView, GroupLineView, TurnLineView } = await import('./lines');
const { IslandHub } = await import('../islandHub');
const { canonicalChildren, canonicalHtml } = await import('../canonicalHtml');
import type { Part, AssistantMessage } from '@/lib/opencode/model';
import { getDeviceInfo } from '@/lib/device';
import type { ChatMessageEntry, TurnRecord } from '../../../lib/turns/types';
import type { NativeContext } from '../types';

let root: Root;
const host = document.createElement('div');
let i18n: ReturnType<typeof useI18n> | null = null;
const Capture = () => {
    i18n = useI18n();
    return null;
};

beforeAll(async () => {
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(<I18nProvider><Capture /></I18nProvider>));
});
afterAll(async () => {
    await act(async () => root.unmount());
    browser.happyDOM.abort();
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

const renderReact = async (element: React.ReactElement): Promise<string> => {
    await act(async () => root.render(<I18nProvider>{element}</I18nProvider>));
    return canonicalChildren(host);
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
    test('a superseded turn line, closed and open, read and unread', async () => {
        const turn = turnOf([user('u1', 'Fix the retry'), assistant('a1', [text('t1', 'Done: the retry stops on abort.')])]);
        for (const [open, unread] of [[false, false], [true, false], [false, true]] as const) {
            const reactHtml = await renderReact(<TurnLine turn={turn} wake={false} open={open} unread={unread} onToggle={() => {}} />);
            const view = new TurnLineView({ turn, wake: false, open, unread, onToggle: () => {} }, context());
            expect(canonicalChildren(view.element)).toBe(reactHtml);
        }
    });

    test('a failed answer tints the icon', async () => {
        const turn = turnOf([user('u1', 'Fix the retry'), failedAssistant('a1', [text('t1', 'Half done')])]);
        const reactHtml = await renderReact(<TurnLine turn={turn} wake={false} open={false} unread={false} onToggle={() => {}} />);
        const view = new TurnLineView({ turn, wake: false, open: false, unread: false, onToggle: () => {} }, context());
        expect(canonicalChildren(view.element)).toBe(reactHtml);
    });

    test('a group line with file changes and commands', async () => {
        const parts = [
            editTool,
            completedTool('b1', 'bash', { command: 'git status' }),
            completedTool('r1', 'read', { filePath: '/project/b.ts' }),
        ];
        const turn = turnOf([user('u1', 'Go'), assistant('a1', parts)]);
        for (const open of [false, true]) {
            const reactHtml = await renderReact(<ActivityGroupLine turn={turn} parts={parts} open={open} onToggle={() => {}} />);
            const view = new GroupLineView({ turn, parts, open, onToggle: () => {} }, context());
            expect(canonicalHtml(view.element)).toBe(reactHtml);
        }
    });

    test('a group of reads only', async () => {
        const parts = [completedTool('r1', 'read', { filePath: '/project/b.ts' }), runningTool('g1', 'grep', { pattern: 'retry' })];
        const turn = turnOf([user('u1', 'Look'), assistant('a1', parts)]);
        const reactHtml = await renderReact(<ActivityGroupLine turn={turn} parts={parts} open={false} onToggle={() => {}} />);
        const view = new GroupLineView({ turn, parts, open: false, onToggle: () => {} }, context());
        expect(canonicalHtml(view.element)).toBe(reactHtml);
    });

    test('the earlier answers fold', async () => {
        const ctx = context();
        const reactHtml = await renderReact(
            <FoldLine icon="chat-history" open={false} onToggle={() => {}}>
                <span className="min-w-0 truncate">{ctx.i18n.t('chat.exchange.earlier', { count: 3 })}</span>
            </FoldLine>,
        );
        const view = new EarlierLinesView({ count: 3, open: false, onToggle: () => {} }, ctx);
        expect(canonicalHtml(view.element)).toBe(reactHtml);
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
