import React, { act } from 'react';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import type { Root } from 'react-dom/client';
import type { RuntimeAPIs } from '@/lib/api/types';
import { CONTEXT_METADATA_KEY, type ContextPartPayload } from '@/lib/messages/contextParts';
import type { Part, Session, UserMessage } from '@/lib/opencode/model';
import type { ChildStoreManager } from '@/sync/child-store';
import { compileAst } from 'tailwindcss';
import { installDom } from '../testing/dom';
import type { IslandHub as IslandHubType } from '../islandHub';
import type { NativeUserMessage, UserMessageInput } from './userMessage';

const importDom = installDom();
const { createRoot } = await import('react-dom/client');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { DedicatedMobileAppProvider } = await import('@/apps/mobileAppContext');
const { I18nProvider } = await import('@/lib/i18n');
const { useSkillsStore } = await import('@/stores/useSkillsStore');
const { useMessageSelectionStore } = await import('@/stores/useMessageSelectionStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { useSnippetsStore } = await import('@/stores/useSnippetsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { SyncProvider, useSyncRuntime } = await import('@/sync/sync-context');
const { ChatSurfaceContext } = await import('../../../chatSurfaceContextValue');
const { ChatColumnSessionContext } = await import('../../../chatColumnSession');
const { BtwForwardContext } = await import('../../../btw/btwForwardContext');
const { onRowExpand } = await import('../../../lib/scroll/timelineScrollIntent');
const { loadMarkdownRendererModule } = await import('../../../markdownRendererLoader');
const { MessageSliceContext } = await import('../../../message/messageSliceContext');
const { IslandHub } = await import('../islandHub');
const { IslandHost } = await import('../IslandHost');
const { useNativeContext } = await import('../useNativeContext');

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
const { parityHtml } = await import('../testing/parity');
const { MessageFilesDisplay } = await import('../../../FileAttachment');
await importDom.restore();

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

let dom: ReturnType<typeof installDom>;
let layoutCallbacks: Set<() => void>;
let mountNode: HTMLDivElement;
let root: Root;
let written: string[];
let childStores: ChildStoreManager;
let rewindSupport: boolean | undefined;

beforeEach(() => {
    dom = installDom();
    layoutCallbacks = new Set();
    written = [];
    rewindSupport = true;
    Object.defineProperty(dom.window.navigator, 'clipboard', { value: { writeText: async (value: string) => { written.push(value); } } });
    windowSetup();
    useUIStore.setState({ userMessageRenderingMode: 'plain', collapsibleUserMessages: true, timeFormatPreference: '24h' });
    useSkillsStore.setState({ skills: [] });
    mountNode = document.createElement('div');
    document.body.append(mountNode);
    root = createRoot(mountNode);
});

function windowSetup() {
    class ResizeObserverStub {
        private readonly callbackWrapper: () => void;
        constructor(callback: (entries: ResizeObserverEntry[]) => void) { this.callbackWrapper = () => callback([]); }
        observe() { layoutCallbacks.add(this.callbackWrapper); }
        unobserve() {}
        disconnect() { layoutCallbacks.delete(this.callbackWrapper); }
    }
    Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, writable: true, value: ResizeObserverStub });
}

afterEach(async () => {
    await act(async () => { root.unmount(); });
    useMessageSelectionStore.getState().end();
    await dom.restore();
});

function NativeFixture({ value, hub }: { value: UserMessageInput; hub: IslandHubType }) {
    const nativeContext = useNativeContext(hub, 'session', '/project');
    const context = React.useMemo(
        () => ({ ...nativeContext, conversationOnlyRewind: rewindSupport }),
        [nativeContext],
    );
    const sync = useSyncRuntime();
    const host = React.useRef<HTMLDivElement>(null);
    const view = React.useRef<NativeUserMessage | null>(null);
    React.useLayoutEffect(() => {
        childStores = sync.childStores;
        const element = host.current;
        if (!element) return;
        if (view.current) view.current.update(value, context);
        else view.current = createNativeUserMessage(value, context);
        if (!view.current.hidden) {
            if (view.current.element.parentElement !== element) element.append(view.current.element);
        }
        else view.current.element.remove();
        hub.commit();
    }, [value, context, hub, sync]);
    React.useLayoutEffect(() => {
        return () => {
            view.current?.dispose();
            view.current?.element.remove();
            view.current = null;
        };
    }, []);
    return <div ref={host} data-fixture="native"><IslandHost hub={hub} /></div>;
}

const mount = async (value: UserMessageInput, { surface = 'default', hub = new IslandHub(), conversationOnlyRewind = true, openReceivedPage, forward }: {
    surface?: 'default' | 'mini-chat' | 'peek';
    hub?: IslandHubType;
    conversationOnlyRewind?: boolean | null;
    openReceivedPage?: (page: { receivedId: string; title: string }) => void;
    forward?: { forward: (role: 'user' | 'assistant', text: string) => void };
} = {}) => {
    rewindSupport = conversationOnlyRewind ?? (conversationOnlyRewind === null ? undefined : true);
    const render = async (next: UserMessageInput) => {
        await act(async () => {
            const fixture = <RuntimeAPIContext.Provider value={runtimeApis}>
                <SyncProvider sdk={sdk} directory="">
                    <I18nProvider>
                        <ChatColumnSessionContext.Provider value={{ sessionId: 'session', directory: '/project' }}>
                            <ChatSurfaceContext.Provider value={surface}>
                                <BtwForwardContext.Provider value={forward ?? null}>
                                <div data-fixture="react">
                                    <MessageSliceContext.Provider value={next.slice ?? null}>
                                        <ChatMessage message={next.message} animateUserOnMount={next.animateUserOnMount} />
                                    </MessageSliceContext.Provider>
                                </div>
                                <NativeFixture value={next} hub={hub} />
                                </BtwForwardContext.Provider>
                            </ChatSurfaceContext.Provider>
                        </ChatColumnSessionContext.Provider>
                    </I18nProvider>
                </SyncProvider>
            </RuntimeAPIContext.Provider>;
            root.render(openReceivedPage ? <DedicatedMobileAppProvider actions={{
                openSharedPage: (route, title) => { if (route.kind === 'received') openReceivedPage({ receivedId: route.receivedId, title }); }, openChanges: unavailable, openFiles: unavailable, openPlan: unavailable, openSourceBoard: unavailable,
            }}>{fixture}</DedicatedMobileAppProvider> : fixture);
        });
    };
    await render(value);
    return {
        react: mountNode.querySelector<HTMLElement>('[data-fixture="react"]')!,
        native: mountNode.querySelector<HTMLElement>('[data-fixture="native"]')!,
        hub,
        render,
    };
};

const normalized = (parent: HTMLElement) => {
    const copy = parent.cloneNode(true);
    if (!(copy instanceof HTMLElement)) throw new Error('Expected an HTML element clone');
    // The retired React renderer uses a direct-action button. Compare the row
    // markup here and cover the native trigger's menu behavior separately.
    for (const rewind of copy.querySelectorAll('button[aria-label="Revert to this message"]')) {
        rewind.removeAttribute('aria-haspopup');
        rewind.removeAttribute('aria-expanded');
    }
    return parityHtml(copy).replace(/oc-user-actions-\d+/g, 'react-id-1');
};

const compare = async (value: UserMessageInput) => {
    const pair = await mount(value);
    expect(normalized(pair.native)).toBe(normalized(pair.react));
    return pair;
};

for (const [label, support, disabled, menu] of [
    ['supported', true, false, true],
    ['unsupported', false, false, false],
    ['unknown', null, true, false],
] as const) {
    test(`${label} rewind capability keeps prompt actions accessible`, async () => {
        const { native } = await mount(input([text('Prompt')]), { conversationOnlyRewind: support });
        const rewind = native.querySelector<HTMLButtonElement>('[aria-label="Revert to this message"]');
        const more = native.querySelector<HTMLButtonElement>('[aria-label="More actions"]');
        expect(rewind?.disabled).toBe(disabled);
        expect(rewind?.hasAttribute('aria-haspopup')).toBe(menu);
        expect(more?.disabled).toBe(false);
        expect(more?.getAttribute('aria-haspopup')).toBe('menu');
    });
}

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

const video: Part = { ...record, id: 'clip', type: 'file', filename: 'demo.mp4', mime: 'video/mp4', url: 'data:video/mp4;base64,AA==' };

test('both user renderers keep only tiles when every citation names an attachment', async () => {
    const { native, react } = await compare(input([text(' [demo.mp4]\n[note.txt] '), video, ...attachments]));
    for (const frame of [native, react]) {
        expect(frame.querySelectorAll('[data-attachment-open], [data-user-text-part]')).toHaveLength(0);
        expect(frame.querySelectorAll('[data-attachment-tile-part]')).toHaveLength(3);
    }
});

test('both renderers keep the poster, citations and other text in a captioned message', async () => {
    const { native, react } = await compare(input([text('[demo.mp4]'), text('Check [missing.mp4]', 'caption'), video]));
    for (const frame of [native, react]) {
        expect(frame.querySelector('[data-attachment-open="demo.mp4"]')).not.toBeNull();
        expect(frame.querySelector('[data-attachment-tile-part="clip"]')).not.toBeNull();
        expect(frame.textContent).toContain('Check [missing.mp4]');
    }
});

test('image and file tiles plus inline attachment citations match ChatMessage', async () => {
    const { hub, native, react } = await compare(input([text('See [note.txt], and [demo.png].'), ...attachments]));
    const strip = hub.getSnapshot().find(({ element }) => element.type === MessageFilesDisplay);
    expect(strip?.node.parentElement === native.querySelector('.snap-mandatory')).toBe(true);
    for (const frame of [native, react]) {
        expect(frame.querySelectorAll('[data-attachment-open]')).toHaveLength(2);
        expect(frame.querySelector('button[aria-label="demo.png"]')).not.toBeNull();
        expect(frame.querySelector('button[aria-label="note.txt"]')).toBeNull();
    }
});

test('a citation inside code keeps a keyboard-accessible tile in both renderers', async () => {
    await loadMarkdownRendererModule();
    const value = input([text('```text\n~~~\n[note.txt]\n```'), ...attachments]);
    const hub = new IslandHub();
    for (const mode of ['plain', 'markdown'] as const) {
        await act(async () => { useUIStore.setState({ userMessageRenderingMode: mode }); });
        const { native, react } = await mount(value, { hub });
        for (const frame of [native, react]) {
            const tile = frame.querySelector<HTMLButtonElement>('button[aria-label="note.txt"]');
            expect(tile?.disabled).toBe(false);
            tile?.focus();
            expect(document.activeElement).toBe(tile);
        }
    }
});

test('an inline citation only replaces the tile for the file it opens', async () => {
    const { native, react } = await compare(input([
        text('See [note.txt] and [archive.zip].'),
        ...attachments,
        { ...record, id: 'second-file', type: 'file', filename: 'note.txt', mime: 'text/plain', url: 'data:text/plain;base64,c2Vjb25k' },
        { ...record, id: 'archive', type: 'file', filename: 'archive.zip', mime: 'application/zip', url: 'data:application/zip;base64,AA==' },
    ]));
    for (const frame of [native, react]) {
        const tiles = frame.querySelectorAll<HTMLButtonElement>('button[aria-label="note.txt"]');
        expect(tiles).toHaveLength(1);
        expect(tiles[0].disabled).toBe(false);
        expect(frame.querySelector<HTMLButtonElement>('button[aria-label="archive.zip"]')?.disabled).toBe(true);
    }
});

test('a clipped citation keeps an openable tile until the chip fits or the message expands', async () => {
    const orderedAttachments = [...attachments].reverse();
    const { native, react } = await compare(input([text(`${longPrompt}\n[note.txt]`), ...orderedAttachments]));
    let chipTop = 60;
    for (const frame of [native, react]) {
        const body = frame.querySelector<HTMLElement>('[data-user-text-part]')!;
        body.style.lineHeight = '20px';
        Object.defineProperties(body, { clientHeight: { value: 40 }, scrollHeight: { value: 80 } });
        const chip = frame.querySelector<HTMLElement>('[data-attachment-open="note.txt"]')!;
        chip.getBoundingClientRect = () => new DOMRect(0, chipTop, 50, 16);
    }
    const measure = async () => {
        await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
        expect(normalized(native)).toBe(normalized(react));
    };
    const tile = (frame: HTMLElement) => frame.querySelector<HTMLButtonElement>('button[aria-label="note.txt"]');
    await measure();
    for (const frame of [native, react]) {
        const fallback = tile(frame);
        const image = frame.querySelector('button[aria-label="demo.png"]');
        const chip = frame.querySelector<HTMLElement>('[data-attachment-open="note.txt"]');
        expect(fallback?.disabled).toBe(false);
        await act(async () => {
            fallback?.focus();
            expect(document.activeElement).toBe(fallback);
            chipTop = 20;
            for (const notify of [...layoutCallbacks]) notify();
        });
        expect(tile(frame)).toBeNull();
        expect(frame.querySelector('button[aria-label="demo.png"]')).toBe(image);
        expect(document.activeElement).toBe(chip);
        await act(async () => { chip?.blur(); });
        chipTop = 60;
        await measure();
    }
    await act(async () => {
        for (const frame of [native, react]) frame.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click();
    });
    await measure();
    for (const frame of [native, react]) expect(tile(frame)).toBeNull();
});

test('a sticky header keeps the file tile when an expanded citation is below its cutoff', async () => {
    const { native, react } = await compare(input([text(`${longPrompt}\n[note.txt]`), ...attachments]));
    mountNode.setAttribute('data-turn-sticky-header', '');
    let headerHeight = 100;
    for (const frame of [native, react]) {
        const body = frame.querySelector<HTMLElement>('[data-user-text-part]')!;
        const headerScroll = body.parentElement!.parentElement!;
        body.style.lineHeight = '20px';
        Object.defineProperties(body, { clientHeight: { value: 40 }, scrollHeight: { value: 160 } });
        Object.defineProperties(headerScroll, { clientHeight: { get: () => headerHeight }, scrollHeight: { value: 160 } });
        const chip = frame.querySelector<HTMLElement>('[data-attachment-open="note.txt"]')!;
        chip.getBoundingClientRect = () => new DOMRect(0, 130, 50, 16);
    }
    await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
    await act(async () => {
        for (const frame of [native, react]) frame.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')?.click();
    });
    await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
    for (const frame of [native, react]) {
        expect(frame.querySelector('.typography-markdown-body.line-clamp-2')).toBeNull();
        expect(frame.querySelector<HTMLButtonElement>('button[aria-label="note.txt"]')?.disabled).toBe(false);
    }
    headerHeight = 160;
    await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
    for (const frame of [native, react]) expect(frame.querySelector('button[aria-label="note.txt"]')).toBeNull();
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

test('Markdown preserves attachment, reference, skill, agent and session chips without the duplicate tile', async () => {
    await loadMarkdownRendererModule();
    useUIStore.setState({ userMessageRenderingMode: 'markdown' });
    useSkillsStore.setState({ skills: [{ id: 'review', name: 'review', scope: 'user', source: 'agents', path: '/tmp/SKILL.md' }] });
    const link = 'https://github.com/openchamber/openchamber/pull/74';
    const { native, react } = await compare(input([
        text(`@plan asks $review, then openchamber://session/ses_example. See [note.txt] and ${link}.`),
        { ...record, id: 'agent', type: 'agent', name: 'plan' },
        ...attachments,
        contextPart({ kind: 'session', sessionId: 'ses_example', title: 'Source session' }),
        contextPart({ kind: 'change-request', provider: 'github', number: 74, url: link, title: 'A reference', sourceLinks: [link] }, 'issue'),
    ]));
    expect(native.querySelector('[data-openchamber-agent-mention]')?.textContent).toBe('@plan');
    expect(native.querySelector('[data-skill-name="review"]')?.textContent).toBe('review');
    for (const frame of [native, react]) {
        expect(frame.querySelector('[data-attachment-open="note.txt"]')).not.toBeNull();
        expect(frame.querySelector('button[aria-label="note.txt"]')).toBeNull();
    }
    expect(native.querySelector('button[title="Source session"]')).not.toBeNull();
    expect(native.querySelector('button[title*="A reference"]')).not.toBeNull();
});

test('mobile prompt and its sheet trigger match ChatMessage', async () => {
    window.__OPENCHAMBER_SURFACE__ = 'mobile';
    const { native } = await compare(input([text('Sent from mobile.')]));
    expect(native.querySelector('[data-message-id]')?.classList.contains('pt-2')).toBe(true);
    expect(native.querySelectorAll('[data-user-message-actions] button')).toHaveLength(1);
});

test('a touch tablet uses the sheet trigger at desktop row height', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 900 });
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
    const { native } = await compare(input([text('Sent from a tablet.')]));
    expect(native.querySelector('[data-user-message-actions]')?.classList.contains('h-8')).toBe(true);
    expect(native.querySelectorAll('[data-user-message-actions] button')).toHaveLength(1);
    expect(native.querySelector('[data-user-message-actions] .tabular-nums')).toBeNull();
});

test('prompt origin link matches ChatMessage', async () => {
    const { native } = await compare(input([text('A prompt from another session.')], {
        metadata: { openchamber: { promptedBy: { sessionID: 'ses_source', title: 'Source session' } } },
    }));
    expect(native.querySelector('button[title="Source session"]')?.getAttribute('dir')).toBe('auto');
});

test('a legacy page without a local id shows its title alone', async () => {
    const { native } = await compare(input([
        contextPart({ kind: 'shared-page', receivedId: null, host: 'localhost', title: 'Shared report', opened: false }),
    ]));
    expect(native.querySelector('button[disabled][data-component="received-page-pill"]')?.textContent).toBe('Shared report');
});

test('a page sent alone and a page inside backticks both open the matching mobile viewer', async () => {
    await loadMarkdownRendererModule();
    useUIStore.setState({ userMessageRenderingMode: 'markdown' });
    const opened: string[] = [];
    const page = contextPart({ kind: 'shared-page', marker: '[Page 12345678]', receivedId: 'rp_1', host: 'localhost', title: 'One', opened: true });
    const { native, react, render } = await mount(input([text('[Page 12345678]'), page]), {
        openReceivedPage: ({ receivedId, title }) => opened.push(`${receivedId}:${title}`),
    });
    for (const frame of [native, react]) {
        expect(frame.querySelector('.typography-markdown-body')?.textContent).toBe('One');
        frame.querySelector<HTMLButtonElement>('[data-component="received-page-pill"]')?.click();
    }
    await render(input([text('`[Page 12345678]`'), page]));
    for (const frame of [native, react]) {
        expect(frame.querySelector('.typography-markdown-body')?.textContent).toBe('`One`');
        frame.querySelector<HTMLButtonElement>('[data-component="received-page-pill"]')?.click();
    }
    expect(opened).toEqual(Array(4).fill('rp_1:One'));
});

for (const mode of ['plain', 'markdown'] as const) {
    test(`received pages stay inline among files and prose in ${mode}`, async () => {
        if (mode === 'markdown') await loadMarkdownRendererModule();
        useUIStore.setState({ userMessageRenderingMode: mode });
        const { native, react } = await compare(input([
            text('See [Page abcdef12] and [note.txt] before [Page 12345678].'),
            ...attachments,
            contextPart({ kind: 'shared-page', marker: '[Page 12345678]', receivedId: 'rp_2', host: 'localhost', title: 'Two', opened: true }, 'second'),
            contextPart({ kind: 'shared-page', marker: '[Page abcdef12]', receivedId: 'rp_1', host: 'localhost', title: 'One', opened: true }, 'first'),
        ]));
        for (const frame of [native, react]) {
            expect(frame.querySelectorAll('[data-component="received-page-pill"]')).toHaveLength(2);
            expect(frame.querySelector('.typography-markdown-body')?.textContent?.replaceAll('\u2060', '')).toBe('See One and note.txt before Two.');
            expect(frame.textContent).not.toContain('Context body');
        }
    });
}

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
    expect(native.querySelector('.typography-markdown-body') === originalText).toBe(true);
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

test('an expanded desktop prompt is expanded before a rebuilt row is measured', async () => {
    Object.defineProperty(window, '__OPENCHAMBER_ELECTRON__', { configurable: true, value: { runtime: 'electron' } });
    const value = input([text(longPrompt)], { id: 'desktop-rebuilt-prompt' });
    const { native } = await mount(value);
    const body = native.querySelector<HTMLElement>('.typography-markdown-body')!;
    body.style.lineHeight = '20px';
    Object.defineProperties(body, { clientHeight: { value: 40 }, scrollHeight: { value: 480 } });
    await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
    const expand = native.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!;
    await act(async () => { expand.click(); });
    await act(async () => { root.render(null); });

    const rebuilt = (await mount(value)).native;
    expect(rebuilt.querySelector('button[aria-expanded="true"]')?.textContent).toBe('Show less');
    expect(rebuilt.querySelector('.line-clamp-2')).toBeNull();
});

test('a clamped prompt redrawn with the same text keeps its Show more link in place', async () => {
    const clamped = (element: Element, value: number, fallback: () => number) => (
        element.classList.contains('typography-markdown-body') ? value : fallback()
    );
    const prototype = window.HTMLElement.prototype;
    const client = Object.getOwnPropertyDescriptor(window.Element.prototype, 'clientHeight');
    const scroll = Object.getOwnPropertyDescriptor(window.Element.prototype, 'scrollHeight');
    Object.defineProperty(prototype, 'clientHeight', { configurable: true, get(this: Element) { return clamped(this, 40, () => client?.get?.call(this) ?? 0); } });
    Object.defineProperty(prototype, 'scrollHeight', { configurable: true, get(this: Element) { return clamped(this, 480, () => scroll?.get?.call(this) ?? 0); } });
    try {
        const { native } = await mount(input([text(longPrompt)]));
        const first = native.querySelector('.typography-markdown-body');
        await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
        const toggle = native.querySelector('button[aria-expanded="false"]');
        expect(toggle?.textContent).toBe('Show more');
        const removed: Node[] = [];
        const watch = new MutationObserver((records) => { for (const record of records) removed.push(...record.removedNodes); });
        watch.observe(native, { childList: true, subtree: true });
        await mount(input([text(longPrompt)]));
        await act(async () => { for (const notify of [...layoutCallbacks]) notify(); });
        watch.disconnect();
        expect(native.querySelector('.typography-markdown-body') === first).toBe(false);
        expect(removed.some((node) => node === toggle || node.contains(toggle))).toBe(false);
        expect(native.querySelector('button[aria-expanded="false"]')?.textContent).toBe('Show more');
    } finally {
        Reflect.deleteProperty(prototype, 'clientHeight');
        Reflect.deleteProperty(prototype, 'scrollHeight');
    }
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

test('plain prompts and prompt origins mount no idle row islands', async () => {
    const { native, react, hub } = await mount(input([text('Prompt')], {
        metadata: { openchamber: { promptedBy: { sessionID: 'ses_source', title: 'Source session' } } },
    }));
    expect(native.querySelector('button[title="Source session"]')?.textContent).toBe('Source session');
    expect(hub.getSnapshot()).toHaveLength(0);
    expect(hub.getOverlaySnapshot()).toHaveLength(0);
    const source: Session = {
        id: 'ses_source', projectID: 'project', title: '  New title  ', directory: '/source', cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
    };
    await act(async () => {
        childStores.ensureChild('/source', { bootstrap: false }).setState({ session: [source] });
    });
    expect(native.querySelector('button[title="New title"]')?.textContent).toBe('New title');
    expect(normalized(native)).toBe(normalized(react));
    await act(async () => {
        childStores.getChild('/source')?.setState({ session: [{ ...source, title: '   ' }] });
    });
    expect(native.querySelector('button[title="Source session"]')?.textContent).toBe('Source session');
    expect(normalized(native)).toBe(normalized(react));
});

test('desktop More opens one overlay and Escape or Tab returns focus to its anchor', async () => {
    const { native, hub } = await mount(input([text('Prompt')]));
    const trigger = native.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')!;
    expect(trigger.getAttribute('data-row-tooltip')).toBe(trigger.getAttribute('aria-label'));
    for (const [key, shiftKey] of [['Escape', false], ['Tab', false], ['Tab', true]] as const) {
        trigger.focus();
        await act(async () => { trigger.click(); });
        expect(hub.getOverlaySnapshot().map(({ anchor }) => anchor === trigger)).toEqual([true]);
        const menu = document.querySelector<HTMLElement>('[role="menu"]');
        expect(menu?.textContent).toContain('Save as snippet');
        menu?.focus();
        const event = new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
        await act(async () => { menu?.dispatchEvent(event); });
        expect(hub.getOverlaySnapshot()).toHaveLength(0);
        expect(document.activeElement === trigger).toBe(true);
        if (key === 'Tab') expect(event.defaultPrevented).toBe(false);
    }
});

test('native desktop actions send the prompt to history, snippets and selection', async () => {
    const { native, hub } = await mount(input([text('Keep my prompt')]));
    const { forkFromMessage, revertToMessage, getDirectoryForSession } = useSessionUIStore.getState();
    const history: unknown[][] = [];
    useSessionUIStore.setState({
        revertToMessage: async (...args) => { history.push(['revert', ...args]); return { filesUnchanged: true }; },
        forkFromMessage: async (...args) => { history.push(['fork', ...args]); },
        getDirectoryForSession: (id: string) => (id === 'session' ? '/nodes/f0f00f5875a1/home/dev/pinned' : getDirectoryForSession(id)),
    });
    useSnippetsStore.getState().closeQuickCreate();
    useMessageSelectionStore.getState().end();
    const choose = async (label: string) => {
        await act(async () => { native.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')?.click(); });
        const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === label);
        expect(item?.textContent).toBe(label);
        await act(async () => { item?.click(); });
        expect(hub.getOverlaySnapshot()).toHaveLength(0);
    };
    try {
        await act(async () => { native.querySelector<HTMLButtonElement>('[aria-label="Revert to this message"]')?.click(); });
        const rewind = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Rewind conversation and files');
        expect(rewind).toBeDefined();
        await act(async () => { rewind?.click(); });
        await choose('Fork from here');
        expect(history).toEqual([['revert', 'session', 'prompt', { files: true }], ['fork', 'session', 'prompt']]);
        await choose('Save as snippet');
        expect(useSnippetsStore.getState().quickCreate?.content).toBe('Keep my prompt');
        expect(useSnippetsStore.getState().quickCreate?.directory).toBe('/nodes/f0f00f5875a1/home/dev/pinned');
        useSessionUIStore.setState({ getDirectoryForSession: () => null });
        await choose('Save as snippet');
        expect(useSnippetsStore.getState().quickCreate?.directory).toBe('/project');
        await choose('Select messages');
        expect(native.querySelector('[data-message-selection-mark]')?.getAttribute('data-message-selection-mark')).toBe('selected');
    } finally {
        useSessionUIStore.setState({ forkFromMessage, revertToMessage, getDirectoryForSession });
        useSnippetsStore.getState().closeQuickCreate();
    }
});

test('peek forwards a prompt with carried context to the main chat in both renderers', async () => {
    const forwarded: Array<['user' | 'assistant', string]> = [];
    const { react, native } = await mount(input([
        contextPart({ kind: 'chat-quote', quote: 'Earlier answer', text: 'why?' }, 'ctx'),
        text('Prompt for the side chat'),
    ]), { surface: 'peek', forward: { forward: (role, value) => { forwarded.push([role, value]); } } });
    expect(normalized(native)).toBe(normalized(react));
    for (const frame of [react, native]) {
        const forward = frame.querySelector<HTMLButtonElement>('button[aria-label="Forward to main chat"]');
        expect(forward).not.toBeNull();
        expect(frame.querySelector('button[aria-label="Copy message text"]')).not.toBeNull();
        expect(frame.querySelector('button[aria-label="Revert to this message"]')).toBeNull();
    }
    const forward = native.querySelector<HTMLButtonElement>('button[aria-label="Forward to main chat"]')!;
    await act(async () => { forward.click(); });
    expect(forwarded).toEqual([['user', 'Prompt for the side chat']]);
});

test('peek offers Select messages for the side chat and marks the prompt for selection in both renderers', async () => {
    useMessageSelectionStore.getState().end();
    const { react, native, hub } = await mount(input([text('Prompt for the side chat')]), {
        surface: 'peek', forward: { forward: () => {} },
    });
    expect(normalized(native)).toBe(normalized(react));
    const trigger = native.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')!;
    await act(async () => { trigger.click(); });
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((node) => node.textContent === 'Select messages');
    expect(item).toBeDefined();
    await act(async () => { item?.click(); });
    expect(useMessageSelectionStore.getState().selection?.sessionId).toBe('session');
    expect(native.querySelector('[data-message-select-unit]')?.getAttribute('data-message-select-unit')).toBe('prompt:prompt');
    expect(native.querySelector('[data-message-selection-mark]')?.getAttribute('data-message-selection-mark')).toBe('selected');
    expect(react.querySelector('[data-message-select-unit]')?.getAttribute('data-message-select-unit')).toBe('prompt:prompt');
    useMessageSelectionStore.getState().end();
    hub.commit();
});

test('peek keeps copy on the prompt without parent-transcript actions and matches ChatMessage', async () => {
    const { react, native } = await mount(input([text('Prompt for the side chat')]), { surface: 'peek' });
    expect(normalized(native)).toBe(normalized(react));
    for (const frame of [react, native]) {
        expect(frame.querySelector('button[aria-label="Copy message text"]')).not.toBeNull();
        expect(frame.querySelector('button[aria-label="Revert to this message"]')).toBeNull();
        expect(frame.querySelector('button[aria-label="More actions"]')).not.toBeNull();
    }
    const copy = native.querySelector<HTMLButtonElement>('button[aria-label="Copy message text"]')!;
    await act(async () => { copy.click(); });
    expect(written).toEqual(['Prompt for the side chat']);
    const more = native.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')!;
    await act(async () => { more.click(); });
    const labels = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent);
    expect(labels).toEqual(['Save as snippet']);
});

test('Mini Chat anchors the attachment-only rewind menu to the arrow and dismisses it without rewinding', async () => {
    const { native, hub, render } = await mount(input(attachments), { surface: 'mini-chat' });
    const { revertToMessage } = useSessionUIStore.getState();
    const calls: unknown[][] = [];
    useSessionUIStore.setState({ revertToMessage: async (...args) => { calls.push(args); return { filesUnchanged: true }; } });
    try {
        expect(native.querySelector('button[aria-label="More actions"]')).toBeNull();
        const arrow = native.querySelector<HTMLButtonElement>('button[aria-label="Revert to this message"]')!;
        arrow.focus();
        await act(async () => { arrow.click(); });
        expect(hub.getOverlaySnapshot().map(({ anchor }) => anchor)).toEqual([arrow]);
        await render(input([...attachments]));
        const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
        expect(menu.textContent).toContain('Rewind conversation only');
        expect(calls).toEqual([]);
        menu.focus();
        await act(async () => { menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
        expect(hub.getOverlaySnapshot()).toHaveLength(0);
        expect(document.activeElement).toBe(arrow);
        expect(calls).toEqual([]);
        await act(async () => { arrow.click(); });
        const only = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent === 'Rewind conversation only')!;
        await act(async () => { only.click(); });
        expect(calls).toEqual([['session', 'prompt', { files: false }]]);
        await act(async () => { arrow.click(); });
        await render(input(attachments, { id: 'another-prompt' }));
        expect(hub.getOverlaySnapshot()).toHaveLength(0);
    } finally { useSessionUIStore.setState({ revertToMessage }); }
});

test('mobile More opens one sheet overlay and releases it on selection', async () => {
    window.__OPENCHAMBER_SURFACE__ = 'mobile';
    const { native, hub } = await mount(input([text('Prompt')]));
    const trigger = native.querySelector<HTMLButtonElement>('[data-user-message-actions] button')!;
    await act(async () => { trigger.click(); });
    expect(hub.getOverlaySnapshot().map(({ anchor }) => anchor === trigger)).toEqual([true]);
    const sheet = document.querySelector('[role="dialog"]');
    expect(sheet?.textContent).toContain('Rewind conversation only');
    expect(sheet?.textContent).toContain('Rewind conversation and files');
    const copy = [...(sheet?.querySelectorAll('button') ?? [])].find((button) => button.textContent?.trim() === 'Copy message');
    expect(copy?.textContent).toContain('Copy message');
    await act(async () => { copy?.click(); });
    expect(written).toEqual(['Prompt']);
    expect(hub.getOverlaySnapshot()).toHaveLength(0);
    expect(hub.getSnapshot()).toHaveLength(0);
});

test('native visibility rules expose the desktop strip on no-hover, hover or keyboard focus', async () => {
    const { native } = await mount(input([text('Prompt')]));
    const original = native.querySelector('[data-user-message-actions]')!;
    const compiler = await compileAst([{ kind: 'at-rule', name: '@tailwind', params: 'utilities', nodes: [] }]);
    const css = compiler.build([...original.firstElementChild!.classList]);
    const style = (hover: string, pointer: string, focus: 'none' | 'mouse' | 'keyboard', hovered = false) => {
        const fixture = original.cloneNode(true);
        if (!(fixture instanceof HTMLElement)) throw new Error('Missing action strip');
        const row = fixture.firstElementChild!;
        const button = row.querySelector('button')!;
        fixture.toggleAttribute('data-test-hovered', hovered);
        button.toggleAttribute('data-test-focused', focus !== 'none');
        button.toggleAttribute('data-test-focus-visible', focus === 'keyboard');
        const result: Record<string, string | undefined> = {};
        const visit = (nodes: typeof css) => {
            for (const node of nodes) {
                if (node.kind === 'rule') {
                    const selector = node.selector.replaceAll('&', '').replaceAll(/:where\(([^)]+)\)/g, '$1')
                        .replace(/^:is\((.*)\)$/, '$1')
                        .replaceAll(/(?<!\\):focus-visible/g, '[data-test-focus-visible]')
                        .replaceAll(/(?<!\\):focus-within/g, ':has([data-test-focused])')
                        .replaceAll(/(?<!\\):hover/g, '[data-test-hovered]');
                    if (row.matches(selector)) visit(node.nodes);
                } else if (node.kind === 'at-rule') {
                    const query = node.params.replaceAll(' ', '');
                    if (query === `(hover:${hover})` || query === `(pointer:${pointer})`) visit(node.nodes);
                } else if (node.kind === 'declaration' && (node.property === 'opacity' || node.property === 'pointer-events')) {
                    result[node.property] = node.value;
                }
            }
        };
        visit(css);
        return result;
    };
    const hidden = { opacity: '0%', 'pointer-events': 'none' };
    const visible = { opacity: '100%', 'pointer-events': 'auto' };
    for (const pointer of ['fine', 'coarse']) {
        expect(style('none', pointer, 'none')).toEqual(visible);
        expect(style('hover', pointer, 'none')).toEqual(hidden);
        expect(style('hover', pointer, 'mouse')).toEqual(hidden);
        expect(style('hover', pointer, 'keyboard')).toEqual(visible);
        expect(style('hover', pointer, 'none', true)).toEqual(visible);
        expect(style('hover', pointer, 'none')).toEqual(hidden);
    }
});
