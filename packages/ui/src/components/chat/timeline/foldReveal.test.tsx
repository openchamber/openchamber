import { expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { SyncProvider } from '@/sync/sync-context';
import { I18nProvider } from '@/lib/i18n';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import type { ChatMessageEntry } from '../lib/turns/types';
import type { MessageListHandle } from './types';

const { default: MessageList } = await import('../MessageList');

let nextRun = 0;

const setupDom = () => {
    const dom = new Window({ url: 'https://app.test' });
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    const requestAnimationFrame = (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; };
    const cancelAnimationFrame = (id: number) => { frames.delete(id); };
    Object.assign(dom, { requestAnimationFrame, cancelAnimationFrame });
    Object.defineProperties(dom.HTMLElement.prototype, {
        clientHeight: { configurable: true, get: () => 800 },
        clientWidth: { configurable: true, get: () => 800 },
    });
    dom.HTMLElement.prototype.getBoundingClientRect = () => new dom.DOMRect(0, 0, 800, 120);
    const matchMedia = dom.matchMedia.bind(dom);
    dom.matchMedia = (query) => {
        const result = matchMedia(query);
        if (query.includes('prefers-reduced-motion')) Object.defineProperty(result, 'matches', { value: true });
        return result;
    };
    const values = {
        window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element,
        Node: dom.Node, localStorage: dom.localStorage, sessionStorage: dom.sessionStorage,
        getComputedStyle: dom.getComputedStyle.bind(dom), ResizeObserver: dom.ResizeObserver, IntersectionObserver: dom.IntersectionObserver, MutationObserver: dom.MutationObserver,
        requestAnimationFrame, cancelAnimationFrame, IS_REACT_ACT_ENVIRONMENT: true,
        CSS: { escape: (value: string) => value },
    };
    const previous = Object.keys(values).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    for (const [name, value] of Object.entries(values)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = () => new Promise(() => {});
    return {
        dom,
        flushFrames: async () => {
            await act(async () => {
                const pending = [...frames.values()];
                frames.clear();
                pending.forEach((callback) => callback(0));
            });
        },
        restore: async () => {
            globalThis.fetch = originalFetch;
            for (const [name, descriptor] of previous) {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else Reflect.deleteProperty(globalThis, name);
            }
            await dom.happyDOM.close();
        },
    };
};

const providers = (children: React.ReactNode) => {
    const sdk = OpenCode.make({ baseUrl: 'https://timeline.test', fetch: () => new Promise<Response>(() => {}) });
    const unavailable = (): never => { throw new Error('Navigation must not call runtime APIs'); };
    const runtime: RuntimeAPIs = {
        runtime: { platform: 'web', isDesktop: false, isVSCode: false },
        get terminal() { return unavailable(); }, get git() { return unavailable(); },
        get files() { return unavailable(); }, get settings() { return unavailable(); },
        get notifications() { return unavailable(); },
        get sourceControl() { return unavailable(); },
    };
    return (
        <RuntimeAPIContext.Provider value={runtime}>
            <ThemeSystemProvider>
                <SyncProvider sdk={sdk} directory="/repo">
                    <I18nProvider>
                        {children}
                    </I18nProvider>
                </SyncProvider>
            </ThemeSystemProvider>
        </RuntimeAPIContext.Provider>
    );
};

test('message anchor on an already-visible reply slice leaves its activity group closed', async () => {
    const env = setupDom();
    const run = `reply-in-group-${++nextRun}`;
    const replyId = `${run}-reply`;
    const textPartId = `${run}-text`;
    const read = (id: string) => ({
        id, callID: id, sessionID: run, messageID: replyId, type: 'tool' as const, tool: 'read',
        state: { status: 'completed' as const, input: {}, output: '', time: { start: 2, end: 3 } },
    });
    const messages: ChatMessageEntry[] = [
        {
            info: { id: `${run}-user`, sessionID: run, role: 'user', time: { created: 1 } },
            parts: [{ id: `${run}-prompt`, sessionID: run, messageID: `${run}-user`, type: 'text', text: 'Check files' }],
        },
        {
            info: {
                id: replyId, sessionID: run, role: 'assistant', agent: 'build', providerID: 'mock', modelID: 'mock',
                finish: 'stop', time: { created: 2, completed: 5 },
            },
            parts: [
                read(`${run}-read-1`),
                read(`${run}-read-2`),
                { id: textPartId, sessionID: run, messageID: replyId, type: 'text', text: 'Here is the answer.', time: { start: 3, end: 5 } },
            ],
        },
    ];
    const ref = React.createRef<MessageListHandle>();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const groupButton = () => host.querySelector<HTMLElement>('[data-row-key^="group:"] button[aria-expanded]');
    try {
        await act(async () => {
            root.render(providers((
                <MessageList ref={ref} sessionKey={run} messages={messages} isLoadingOlder={false} sessionIsWorking={false} scrollContainerProps={{ 'data-scrollbar': 'chat' }} />
            )));
        });
        for (let i = 0; i < 3; i += 1) await env.flushFrames();

        expect(groupButton()?.getAttribute('aria-expanded')).toBe('false');
        const replyRow = host.querySelector(`[data-message-id="${replyId}"]`);
        expect(replyRow?.textContent).toContain('Here is the answer.');

        await act(async () => {
            ref.current?.alignViewportAnchor({ messageId: replyId, offsetTop: 12 });
        });
        for (let i = 0; i < 5; i += 1) await env.flushFrames();

        expect(groupButton()?.getAttribute('aria-expanded')).toBe('false');
    } finally {
        await act(async () => root.unmount());
        await env.restore();
    }
});

test('message anchor on a step hidden inside a closed activity group still opens that group', async () => {
    const env = setupDom();
    const run = `step-in-group-${++nextRun}`;
    const stepId = `${run}-step`;
    const answerId = `${run}-answer`;
    const read = (id: string) => ({
        id, callID: id, sessionID: run, messageID: stepId, type: 'tool' as const, tool: 'read',
        state: { status: 'completed' as const, input: {}, output: '', time: { start: 2, end: 3 } },
    });
    const messages: ChatMessageEntry[] = [
        {
            info: { id: `${run}-user`, sessionID: run, role: 'user', time: { created: 1 } },
            parts: [{ id: `${run}-prompt`, sessionID: run, messageID: `${run}-user`, type: 'text', text: 'Check files' }],
        },
        {
            info: {
                id: stepId, sessionID: run, role: 'assistant', agent: 'build', providerID: 'mock', modelID: 'mock',
                finish: 'tool-calls', time: { created: 2, completed: 4 },
            },
            parts: [read(`${run}-read-1`), read(`${run}-read-2`)],
        },
        {
            info: {
                id: answerId, sessionID: run, role: 'assistant', agent: 'build', providerID: 'mock', modelID: 'mock',
                finish: 'stop', time: { created: 4, completed: 6 },
            },
            parts: [{ id: `${run}-answer-text`, sessionID: run, messageID: answerId, type: 'text', text: 'Done.', time: { start: 5, end: 6 } }],
        },
    ];
    const ref = React.createRef<MessageListHandle>();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const groupButton = () => host.querySelector<HTMLElement>('[data-row-key^="group:"] button[aria-expanded]');
    try {
        await act(async () => {
            root.render(providers((
                <MessageList ref={ref} sessionKey={run} messages={messages} isLoadingOlder={false} sessionIsWorking={false} scrollContainerProps={{ 'data-scrollbar': 'chat' }} />
            )));
        });
        for (let i = 0; i < 3; i += 1) await env.flushFrames();

        expect(groupButton()?.getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector(`[data-message-id="${stepId}"]`)).toBeNull();

        await act(async () => {
            ref.current?.alignViewportAnchor({ messageId: stepId, offsetTop: 12 });
        });
        for (let i = 0; i < 5; i += 1) await env.flushFrames();

        expect(groupButton()?.getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelector(`[data-message-id="${stepId}"]`)).not.toBeNull();
    } finally {
        await act(async () => root.unmount());
        await env.restore();
    }
});
