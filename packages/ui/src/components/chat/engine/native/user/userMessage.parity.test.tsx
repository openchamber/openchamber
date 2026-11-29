import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { CONTEXT_METADATA_KEY, type ContextPartPayload } from '@/lib/messages/contextParts';
import type { Part, UserMessage } from '@/lib/opencode/model';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useMessageSelectionStore } from '@/stores/useMessageSelectionStore';
import { useUIStore } from '@/stores/useUIStore';
import { SyncProvider } from '@/sync/sync-context';
import { ChatColumnSessionContext } from '../../../chatColumnSession';
import { onRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import { loadMarkdownRendererModule } from '../../../markdownRendererLoader';
import { MessageSliceContext } from '../../../message/messageSliceContext';
import { IslandHub } from '../islandHub';
import { IslandHost } from '../IslandHost';
import { useNativeContext } from '../useNativeContext';
import type { NativeUserMessage, UserMessageInput } from './userMessage';

const unavailable = (): never => { throw new Error('Message rendering must not call runtime APIs'); };
const runtimeApis: RuntimeAPIs = {
    runtime: { platform: 'web', isDesktop: false, isVSCode: false },
    get terminal() { return unavailable(); },
    get git() { return unavailable(); },
    files: { listDirectory: unavailable, search: unavailable, createDirectory: unavailable },
    get settings() { return unavailable(); },
    get permissions() { return unavailable(); },
    get notifications() { return unavailable(); },
    get sourceControl() { return unavailable(); },
};
const sdk = OpenCode.make({
    baseUrl: 'http://localhost',
    fetch: async (request) => new URL(String(request)).pathname.includes('event')
        ? new Response(new ReadableStream({}), { headers: { 'Content-Type': 'text/event-stream' } })
        : Response.json([]),
});
const { default: ChatMessage } = await import('../../../ChatMessage');
const { createNativeUserMessage } = await import('./userMessage');
const { UserMessageActions } = await import('./UserMessageIslands');
const { MessageFilesDisplay } = await import('../../../FileAttachment');

const record = { sessionID: 'session', messageID: 'prompt' };
const text = (value: string, id = 'text'): Part => ({ ...record, id, type: 'text', text: value });
const contextPart = (payload: ContextPartPayload, id = 'context'): Part => ({
    ...record, id, type: 'text', text: 'Context body', metadata: { [CONTEXT_METADATA_KEY]: payload },
});
const input = (parts: Part[], extra: Partial<UserMessage> = {}): UserMessageInput => ({
    message: { info: { sessionID: 'session', id: 'prompt', role: 'user', time: { created: 1_700_000_000_000 }, ...extra }, parts },
});
const longPrompt = 'A long line that wraps in the text column. '.repeat(30);
const attachments: Part[] = [
    { ...record, id: 'image', type: 'file', filename: 'demo.png', mime: 'image/png', url: 'data:image/png;base64,AA==' },
    { ...record, id: 'file', type: 'file', filename: 'note.txt', mime: 'text/plain', url: 'data:text/plain;base64,aGVsbG8=' },
];

let browser: Window;
let saved: Map<string, PropertyDescriptor | undefined>;
let layoutCallbacks: Set<() => void>;
let mountNode: HTMLDivElement;
let root: Root;
let written: string[];

beforeEach(() => {
    browser = new Window({ url: 'http://localhost/' });
    windowSetup(browser);
    layoutCallbacks = new Set();
    written = [];
    Object.defineProperty(browser.navigator, 'clipboard', { value: { writeText: async (value: string) => { written.push(value); } } });
    useUIStore.setState({ userMessageRenderingMode: 'plain', collapsibleUserMessages: true, timeFormatPreference: '24h' });
    useSkillsStore.setState({ skills: [] });
    mountNode = document.createElement('div');
    document.body.append(mountNode);
    root = createRoot(mountNode);
});

function windowSetup(window: Window) {
    class ResizeObserverStub {
        private readonly callbackWrapper: () => void;
        constructor(callback: (entries: ResizeObserverEntry[]) => void) { this.callbackWrapper = () => callback([]); }
        observe() { layoutCallbacks.add(this.callbackWrapper); }
        unobserve() {}
        disconnect() { layoutCallbacks.delete(this.callbackWrapper); }
    }
    const globals = {
        window, document: window.document, navigator: window.navigator, localStorage: window.localStorage,
        customElements: window.customElements, Node: window.Node, NodeList: window.NodeList, Element: window.Element,
        HTMLElement: window.HTMLElement, HTMLButtonElement: window.HTMLButtonElement, SVGElement: window.SVGElement,
        Event: window.Event, CustomEvent: window.CustomEvent, MouseEvent: window.MouseEvent, KeyboardEvent: window.KeyboardEvent,
        ResizeObserver: ResizeObserverStub, MutationObserver: window.MutationObserver,
        getComputedStyle: window.getComputedStyle.bind(window), requestAnimationFrame: window.requestAnimationFrame.bind(window),
        cancelAnimationFrame: window.cancelAnimationFrame.bind(window), IS_REACT_ACT_ENVIRONMENT: true,
    };
    saved = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    }
}

afterEach(async () => {
    await act(async () => { root.unmount(); });
    useMessageSelectionStore.getState().end();
    await browser.happyDOM.abort();
    for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

function NativeFixture({ value, hub }: { value: UserMessageInput; hub: IslandHub }) {
    const context = useNativeContext(hub, 'session', undefined);
    const host = React.useRef<HTMLDivElement>(null);
    const view = React.useRef<NativeUserMessage | null>(null);
    React.useLayoutEffect(() => {
        const element = host.current;
        if (!element) return;
        if (view.current) view.current.update(value, context);
        else view.current = createNativeUserMessage(value, context);
        if (!view.current.hidden) {
            if (view.current.element.parentElement !== element) element.append(view.current.element);
        }
        else view.current.element.remove();
        hub.commit();
    }, [value, context, hub]);
    React.useLayoutEffect(() => {
        return () => {
            view.current?.dispose();
            view.current?.element.remove();
            view.current = null;
        };
    }, []);
    return <div ref={host} data-fixture="native"><IslandHost hub={hub} /></div>;
}

const mount = async (value: UserMessageInput) => {
    const hub = new IslandHub();
    await act(async () => {
        root.render(<RuntimeAPIContext.Provider value={runtimeApis}>
            <SyncProvider sdk={sdk} directory="">
                <I18nProvider>
                    <ChatColumnSessionContext.Provider value={{ sessionId: 'session', directory: null }}>
                        <div data-fixture="react">
                            <MessageSliceContext.Provider value={value.slice ?? null}>
                                <ChatMessage message={value.message} animateUserOnMount={value.animateUserOnMount} />
                            </MessageSliceContext.Provider>
                        </div>
                        <NativeFixture value={value} hub={hub} />
                    </ChatColumnSessionContext.Provider>
                </I18nProvider>
            </SyncProvider>
        </RuntimeAPIContext.Provider>);
    });
    return {
        react: mountNode.querySelector<HTMLElement>('[data-fixture="react"]')!,
        native: mountNode.querySelector<HTMLElement>('[data-fixture="native"]')!,
        hub,
    };
};

// Keep every element and authored attribute. React-generated menu IDs differ
// between roots.
function normalized(parent: HTMLElement): string {
    const clone = parent.cloneNode(true);
    if (!(clone instanceof HTMLElement)) throw new Error('The message fixture must be an HTML element');
    for (const host of clone.querySelectorAll('[data-oc-island]')) {
        while (host.firstChild) host.before(host.firstChild);
        host.remove();
    }
    for (const node of clone.querySelectorAll('*')) {
        const attributes = [...node.attributes].map(({ name, value }) => ({
            name,
            value: value.replace(/(?:«r[0-9a-z]+»|:[rR][0-9a-z]+:|_[rR]_[0-9a-z]+_)/g, 'react-id'),
        })).sort((a, b) => a.name.localeCompare(b.name));
        for (const attr of [...node.attributes]) node.removeAttributeNode(attr);
        for (const { name, value } of attributes) node.setAttribute(name, value);
    }
    const walker = document.createTreeWalker(clone, 128);
    const comments: Node[] = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    for (const comment of comments) comment.parentNode?.removeChild(comment);
    return clone.innerHTML;
}

const compare = async (value: UserMessageInput) => {
    const pair = await mount(value);
    expect(normalized(pair.native)).toBe(normalized(pair.react));
    const islands = pair.hub.getSnapshot();
    expect(islands.at(-1)?.element.type).toBe(UserMessageActions);
    const actionsParent = pair.native.querySelector('[data-message-select-unit]') ?? pair.native.querySelector('.relative.flex.flex-col');
    expect(islands.at(-1)?.node.parentElement === actionsParent).toBe(true);
    return pair;
};

test('native user text, RTL line markers and desktop actions match ChatMessage', async () => {
    await compare(input([text('Hello <world>.\nمرحبا في الدردشة.\nOne more line.')]));
});

test('native user markdown matches ChatMessage', async () => {
    await loadMarkdownRendererModule();
    useUIStore.setState({ userMessageRenderingMode: 'markdown' });
    const { react, native } = await compare(input([text('**Bold** and `x < 3`.\n\n- One\n- Two')]));
    expect(native.querySelector('strong')?.textContent).toBe('Bold');
    expect(react.querySelector('strong')?.textContent).toBe('Bold');
});

test('image and file tiles plus inline attachment citations match ChatMessage', async () => {
    const { hub, native } = await compare(input([text('See [note.txt], and [demo.png].'), ...attachments]));
    const strip = hub.getSnapshot().find(({ element }) => element.type === MessageFilesDisplay);
    expect(strip?.node.parentElement === native.querySelector('.snap-mandatory')).toBe(true);
    expect(native.querySelectorAll('[data-attachment-open]')).toHaveLength(2);
});

test('a terminal context and inline repository reference match ChatMessage', async () => {
    const link = 'https://github.com/openchamber/openchamber/pull/74';
    const { native } = await compare(input([
        contextPart({ kind: 'terminal', terminalId: 'terminal', terminalLabel: 'Shell', startLine: 2, endLine: 3, output: 'done' }),
        text(`Please read ${link}.`),
        contextPart({ kind: 'change-request', provider: 'github', number: 74, url: link, title: 'A reference', sourceLinks: [link] }, 'issue'),
    ]));
    expect(native.querySelector('button[title*="A reference"]')).not.toBeNull();
    expect(native.querySelector('.snap-mandatory')).toBeNull();
    expect(native.textContent).toContain('Shell');
});

test('skill, session and agent mentions match ChatMessage', async () => {
    useSkillsStore.setState({ skills: [{ id: 'review', name: 'review', scope: 'user', source: 'agents', path: '/tmp/SKILL.md' }] });
    const { native } = await compare(input([
        text('@plan asks $review, then openchamber://session/ses_example.'),
        { ...record, id: 'agent', type: 'agent', name: 'plan' },
        contextPart({ kind: 'session', sessionId: 'ses_example', title: 'Source session' }),
    ]));
    expect(native.querySelector('a[href*="docs/agents/#plan"]')?.textContent).toBe('@plan');
    expect(native.querySelector('button[title="$review"]')?.textContent).toBe('review');
    expect(native.querySelector('button[title="Source session"]')?.textContent).toBe('Source session');
});

test('native Markdown preserves attachment, reference, skill, agent and session chips', async () => {
    await loadMarkdownRendererModule();
    useUIStore.setState({ userMessageRenderingMode: 'markdown' });
    useSkillsStore.setState({ skills: [{ id: 'review', name: 'review', scope: 'user', source: 'agents', path: '/tmp/SKILL.md' }] });
    const link = 'https://github.com/openchamber/openchamber/pull/74';
    const { native } = await compare(input([
        text(`@plan asks $review, then openchamber://session/ses_example. See [note.txt] and ${link}.`),
        { ...record, id: 'agent', type: 'agent', name: 'plan' },
        ...attachments,
        contextPart({ kind: 'session', sessionId: 'ses_example', title: 'Source session' }),
        contextPart({ kind: 'change-request', provider: 'github', number: 74, url: link, title: 'A reference', sourceLinks: [link] }, 'issue'),
    ]));
    expect(native.querySelector('[data-openchamber-agent-mention]')?.textContent).toBe('@plan');
    expect(native.querySelector('[data-skill-name="review"]')?.textContent).toBe('review');
    expect(native.querySelector('[data-attachment-open="note.txt"]')).not.toBeNull();
    expect(native.querySelector('button[title="Source session"]')).not.toBeNull();
    expect(native.querySelector('button[title*="A reference"]')).not.toBeNull();
});

test('mobile prompt and its sheet trigger match ChatMessage', async () => {
    window.__OPENCHAMBER_SURFACE__ = 'mobile';
    const { native } = await compare(input([text('Sent from mobile.')]));
    expect(native.querySelector('[data-message-id]')?.classList.contains('pt-2')).toBe(true);
    expect(native.querySelectorAll('[data-user-message-actions] button')).toHaveLength(1);
});

test('prompt origin link matches ChatMessage', async () => {
    const { native } = await compare(input([text('A prompt from another session.')], {
        metadata: { openchamber: { promptedBy: { sessionID: 'ses_source', title: 'Source session' } } },
    }));
    expect(native.querySelector('button[title="Source session"]')?.getAttribute('dir')).toBe('auto');
});

test('shared page preview mounts inside the native card with the original markup', async () => {
    const { native, hub } = await compare(input([
        contextPart({ kind: 'shared-page', receivedId: null, host: 'localhost', title: 'Shared report', opened: false }),
    ]));
    const card = native.querySelector('[data-component="received-page-card"]');
    expect(card?.textContent).toContain('Shared report');
    expect(hub.getSnapshot().some((island) => island.node === card)).toBe(true);
});

test('pending steer and sliced prompt attributes match ChatMessage', async () => {
    const value = input([text('While you work')], { pending: true, steer: true });
    value.slice = { from: { partId: 'text', offset: 3 }, to: { partId: 'text', offset: 10 }, index: 1, count: 3 };
    const { native } = await compare(value);
    expect(native.querySelector('[data-user-message-waiting]')).not.toBeNull();
    expect(native.querySelector('[data-message-row="1/3"]')?.getAttribute('id')).toBeNull();
});

test('the steer status exists but stays silent during the wait grace period', async () => {
    const { native } = await compare(input([text('While you work')], { time: { created: Date.now() }, pending: true, steer: true }));
    expect(native.querySelector('[role="status"]')?.textContent).toBe('');
    expect(native.querySelector('[data-user-message-waiting]')).toBeNull();
});

test('hidden user records have no row markup', async () => {
    const { native, react, hub } = await mount(input([]));
    expect(native.innerHTML).toBe('');
    expect(react.innerHTML).toBe('');
    expect(hub.getSnapshot()).toHaveLength(0);
});

test('selection inserts a direct native marker with the shared checkbox', async () => {
    const { native, react } = await compare(input([text('Select this prompt.')]));
    const originalText = native.querySelector('.typography-markdown-body');
    await act(async () => { useMessageSelectionStore.getState().begin('session', 'prompt:prompt'); });
    expect(normalized(native)).toBe(normalized(react));
    expect(native.querySelector('[data-message-select-unit] > [data-message-selection-mark="selected"] [role="checkbox"]')).not.toBeNull();
    expect(native.querySelector('.typography-markdown-body')).toBe(originalText);
});

test('show more dispatches row-expand while still clamped; the expanded DOM matches ChatMessage', async () => {
    const { native, react } = await compare(input([text(longPrompt)]));
    for (const frame of [react, native]) {
        const body = frame.querySelector<HTMLElement>('.typography-markdown-body')!;
        body.style.lineHeight = '20px';
        Object.defineProperties(body, { clientHeight: { value: 40 }, scrollHeight: { value: 480 } });
    }
    await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
    expect(normalized(native)).toBe(normalized(react));
    const events: boolean[] = [];
    const stop = onRowExpand(native, () => { events.push(Boolean(native.querySelector('.line-clamp-2'))); });
    await act(async () => {
        for (const frame of [react, native]) frame.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click();
    });
    stop();
    expect(events).toEqual([true]);
    expect(normalized(native)).toBe(normalized(react));
    expect(native.querySelector('button[aria-expanded="true"]')?.textContent).toBe('Show less');
});

test('expanding a prompt in a stuck header keeps the timeline following', async () => {
    const { native } = await compare(input([text(longPrompt)]));
    mountNode.setAttribute('data-scrollbar', 'chat');
    native.setAttribute('data-turn-sticky-header', '');
    const body = native.querySelector<HTMLElement>('.typography-markdown-body')!;
    body.style.lineHeight = '20px';
    Object.defineProperties(body, { clientHeight: { value: 40 }, scrollHeight: { value: 480 } });
    await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
    let expands = 0;
    const stop = onRowExpand(native, () => { expands += 1; });
    await act(async () => { native.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click(); });
    stop();
    expect(native.querySelector('button[aria-expanded="true"]')?.textContent).toBe('Show less');
    expect(expands).toBe(0);
});

test('copy writes the exact same text as ChatMessage and displays its copied mark', async () => {
    const { native, react } = await compare(input([text('First paragraph\nline two'), text('Second paragraph', 'second')]));
    await act(async () => {
        for (const frame of [react, native]) frame.querySelector<HTMLButtonElement>('[aria-label="Copy message text"]')?.click();
    });
    expect(written).toEqual(['First paragraph\nline two\n\nSecond paragraph', 'First paragraph\nline two\n\nSecond paragraph']);
    expect(native.querySelector('[aria-label="Copy message text"] use')?.getAttribute('href')).toBe('#oc-check');
});
