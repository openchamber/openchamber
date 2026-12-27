import { afterEach, beforeAll, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { installDom } from '../testing/dom';
import type { ThemeContextValue } from '@/contexts/theme-system-context';
import type { RuntimeAPIs } from '@/lib/api/types';
import { FULL_CONTEXT_DIFF_LINES } from '@/components/views/diffView/diffContextLines';
import type { AssistantMessage, Part, ReasoningPart, TextPart, ToolPart } from '@/lib/opencode/model';
import type { SessionNotice } from '@/lib/opencode/session-notices';
import { gitlabLikeDescriptor } from '@/lib/source-control/providers/descriptor.fixture';
import { useSourceControlProviderRegistry } from '@/lib/source-control/providers/registry';
import { delay } from '@/lib/timing/delay';
import type { ChatSurfaceMode } from '../../../chatSurfaceContextValue';
import { applyRetryOverlay } from '../../../lib/turns/applyRetryOverlay';
import type { TurnGroupingContext } from '../../../lib/turns/types';
import type { NativeView } from '../types';
import type { AssistantMessageInput } from './assistantMessage';

const moduleDom = installDom();
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { getRegisteredRuntimeAPIs, registerRuntimeAPIs } = await import('@/contexts/runtimeAPIRegistry');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { I18nProvider, useI18nStore } = await import('@/lib/i18n');
const { sessionNoticePart } = await import('@/lib/opencode/session-notices');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { useUIStore } = await import('@/stores/useUIStore');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useMessageSelectionStore } = await import('@/stores/useMessageSelectionStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { SyncProvider } = await import('@/sync/sync-context');
const { markCachedTranscript } = await import('@/sync/transcript-cache');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { opencodeClient } = await import('@/lib/opencode/client');
const { useGuestsStore } = await import('@/lib/guests/store');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { useGuestActionHostStore } = await import('@/lib/guests/run-action');
const { default: ChatMessage } = await import('../../../ChatMessage');
const { ChatColumnSessionContext } = await import('../../../chatColumnSession');
const { ChatSurfaceContext } = await import('../../../chatSurfaceContextValue');
const { loadMarkdownRendererModule } = await import('../../../markdownRendererLoader');
const { MessageSliceContext } = await import('../../../message/messageSliceContext');
const { findTermRanges } = await import('../../../search/chatSearchHighlight');
const { requestReasoningReveal } = await import('../../../search/reasoningReveal');
const { canonicalChildren } = await import('../canonicalHtml');
const { IslandHost } = await import('../IslandHost');
const { IslandHub: createIslandHub } = await import('../islandHub');
type IslandHub = InstanceType<typeof createIslandHub>;
const { useNativeContext } = await import('../useNativeContext');
const { createNativeAssistantMessage } = await import('./assistantMessage');
await moduleDom.restore();

const unavailable = (): never => { throw new Error('Rendering called an unexpected runtime API'); };
const runtimeApis = (runtime: RuntimeAPIs['runtime'], editor?: RuntimeAPIs['editor']): RuntimeAPIs => ({
    runtime, editor,
    get terminal() { return unavailable(); },
    get git() { return unavailable(); },
    files: { listDirectory: unavailable, search: unavailable, createDirectory: unavailable },
    get settings() { return unavailable(); },
    get notifications() { return unavailable(); },
    get sourceControl() { return unavailable(); },
});
const runtime = runtimeApis({ platform: 'web', isDesktop: false, isVSCode: false });
const theme = getDefaultTheme(false);
const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
    setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable,
    deleteImportedTheme: unavailable,
    themeMode: 'light', setThemeMode: unavailable, lightThemeId: theme.metadata.id,
    darkThemeId: getDefaultTheme(true).metadata.id, setLightThemePreference: unavailable, setDarkThemePreference: unavailable,
};
const sdk = OpenCode.make({
    baseUrl: 'http://localhost',
    fetch: async (request) => new URL(String(request)).pathname.includes('event')
        ? new Response(new ReadableStream({}), { headers: { 'Content-Type': 'text/event-stream' } })
        : Response.json([]),
});
const sessionId = 'assistant-parity';
const messageId = 'answer';
const record = { messageID: messageId, sessionID: sessionId };
const created = 1_700_000_000_000;
const completed = created + 3_000;
const turn: TurnGroupingContext = {
    turnId: 'prompt', snapshotTurnId: 'prompt', isFirstAssistantInTurn: true, isLastAssistantInTurn: true,
    isLatestTurn: true, isWorking: false, hasTools: false, hasReasoning: false,
    opensAnswerText: true, userMessageCreatedAt: created - 2_000,
};
const text = (value: string, id = 'text', settled = true): TextPart => ({
    ...record, type: 'text', id, text: value, time: { start: created, end: settled ? completed : undefined },
});
const reasoning: ReasoningPart = {
    ...record, type: 'reasoning', id: 'reasoning', text: 'Checking some details.', time: { start: created, end: completed },
};
function tool(name: string): ToolPart {
    return {
        ...record, id: `tool-${name}`, callID: `call-${name}`, type: 'tool', tool: name,
        state: { status: 'completed', input: { filePath: '/project/src/a.ts', command: 'git status' }, output: 'Done', time: { start: created, end: completed } },
    };
}
const response = text('## Answer\n\nThe result is ready.');
const assistant = (parts: Part[] = [response], extra: Partial<AssistantMessage> = {}): AssistantMessageInput => ({
    message: { info: { id: messageId, sessionID: sessionId, role: 'assistant', agent: 'build', providerID: 'openai',
        modelID: 'model-parity', time: { created, completed }, finish: 'stop', ...extra }, parts },
    turnGroupingContext: turn,
});
const streaming = (value: string): AssistantMessageInput => ({
    ...assistant([tool('read'), text(value, 'text', false)], { time: { created }, finish: undefined }),
    isInActiveTurn: true, activeStreamingPhase: 'cooldown',
});

let browser: Window;
let root: Root;
let host: HTMLDivElement;
let saved: Map<string, PropertyDescriptor | undefined>;
let oldDirectory: ReturnType<typeof useDirectoryStore.getState>;
let oldUi: ReturnType<typeof useUIStore.getState>;
let view: NativeView<AssistantMessageInput> | undefined;
let sessions: ReturnType<typeof useGlobalSessionsStore.getState>['entityById'];
let registeredRuntime: RuntimeAPIs | null;

beforeAll(async () => {
    await loadMarkdownRendererModule();
    await import('../../../message/ToolOutputDialog');
    await import('../../../markdown/renderMarkdownForExport');
});
beforeEach(() => {
    browser = new Window({ url: 'http://localhost/' });
    const globals = {
        window: browser, document: browser.document, navigator: browser.navigator,
        localStorage: browser.localStorage, customElements: browser.customElements,
        Node: browser.Node, NodeFilter: browser.NodeFilter, Text: browser.Text, NodeList: browser.NodeList, Element: browser.Element,
        HTMLElement: browser.HTMLElement, SVGElement: browser.SVGElement, HTMLButtonElement: browser.HTMLButtonElement,
        HTMLAnchorElement: browser.HTMLAnchorElement, Event: browser.Event, CustomEvent: browser.CustomEvent,
        MouseEvent: browser.MouseEvent, KeyboardEvent: browser.KeyboardEvent, WheelEvent: browser.WheelEvent, Range: browser.Range,
        DOMParser: browser.DOMParser, XMLSerializer: browser.XMLSerializer,
        isSecureContext: false, ClipboardItem: undefined,
        MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
        IntersectionObserver: browser.IntersectionObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
        requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
        cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
        fetch: async (input: Request | string | URL) => {
            const pathname = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
            if (pathname === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
            if (pathname.endsWith('/location')) return Response.json({ directory: '/project', project: { directory: '/project' } });
            if (pathname.endsWith('/home')) return Response.json({ home: '/home/test' });
            return Response.json([]);
        },
    };
    saved = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    oldDirectory = useDirectoryStore.getState();
    useDirectoryStore.setState({ currentDirectory: '', isHomeReady: true });
    oldUi = useUIStore.getState();
    registeredRuntime = getRegisteredRuntimeAPIs();
    sessions = useGlobalSessionsStore.getState().entityById;
    useUIStore.setState({ showReasoningTraces: true, collapsibleThinkingBlocks: true, expandReasoningWhileStreaming: false, showSplitAssistantMessageActions: false, copyMessagesAsPlainText: false });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => {
        view?.dispose();
        root.unmount();
    });
    view = undefined;
    requestReasoningReveal(null);
    useMessageSelectionStore.getState().end();
    useGlobalSessionsStore.setState({ entityById: sessions });
    useUIStore.setState(oldUi);
    useDirectoryStore.setState(oldDirectory);
    registerRuntimeAPIs(registeredRuntime);
    await browser.happyDOM.abort();
    for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

function NativeFixture({ value, hub, directory }: { value: AssistantMessageInput; hub: IslandHub; directory?: string }) {
    const context = useNativeContext(hub, sessionId, directory);
    const ref = React.useRef<HTMLDivElement>(null);
    React.useLayoutEffect(() => {
        if (view) {
            view.update(value, context);
        } else {
            view = createNativeAssistantMessage(value, context);
            ref.current?.append(view.element);
        }
        hub.commit();
    }, [context, hub, value]);
    return <div data-native="" ref={ref}><IslandHost hub={hub} /></div>;
}

async function draw(value: AssistantMessageInput, surface: ChatSurfaceMode = 'default', hub = new createIslandHub(), directory?: string) {
    await act(async () => {
        root.render(
            <RuntimeAPIContext.Provider value={getRegisteredRuntimeAPIs() ?? runtime}>
                <SyncProvider sdk={sdk} directory="/project">
                    <ThemeSystemContext.Provider value={themeContext}>
                        <I18nProvider>
                            <ChatColumnSessionContext.Provider value={{ sessionId, directory: directory ?? null }}>
                                <ChatSurfaceContext.Provider value={surface}>
                                    <div data-react="">
                                        <MessageSliceContext.Provider value={value.slice ?? null}>
                                            <ChatMessage {...value} />
                                        </MessageSliceContext.Provider>
                                    </div>
                                    <NativeFixture value={value} hub={hub} directory={directory} />
                                </ChatSurfaceContext.Provider>
                            </ChatColumnSessionContext.Provider>
                        </I18nProvider>
                    </ThemeSystemContext.Provider>
                </SyncProvider>
            </RuntimeAPIContext.Provider>,
        );
    });
    const react = host.querySelector('[data-react]');
    const native = host.querySelector('[data-native]');
    if (!react || !native) throw new Error('Fixture failed to mount');
    return { react, native, hub };
}

function markup(node: Element): string {
    const copy = node.cloneNode(true);
    if (!(copy instanceof Element)) throw new Error('The fixture must be an element');
    for (const anchor of copy.querySelectorAll('[data-oc-island]')) {
        anchor.replaceWith(...anchor.childNodes);
    }
    for (const element of copy.querySelectorAll('*')) {
        if (element.matches('[data-slot="tooltip-trigger"]') && element.closest('[data-message-footer] > :first-child, [data-message-actions]')) {
            element.removeAttribute('data-row-tooltip');
            element.removeAttribute('data-base-ui-tooltip-trigger');
            element.removeAttribute('id');
        }
        if (element.matches('[data-message-footer] > .flex-wrap button[aria-expanded]')) element.removeAttribute('data-row-tooltip');
        for (const name of element.getAttributeNames()) {
            const value = element.getAttribute(name);
            if (value === null) continue;
            let normalized = value.replace(/(?:«r[a-z0-9]+»|:[rR][a-z0-9]+:|_[rR]_[a-z0-9]+_|oc-error-detail-\d+|oc-reasoning-\d+|oc-notice-detail-\d+)/g, 'react-id');
            if (name === 'style') normalized = normalized.replace(/\s*:\s*/g, ':').replace(/\s*;\s*/g, ';').replace(/;$/, '');
            if (value !== normalized) element.setAttribute(name, normalized);
        }
    }
    return canonicalChildren(copy);
}

async function compare(value: AssistantMessageInput, surface?: ChatSurfaceMode, directory?: string) {
    const { react, native } = await draw(value, surface, undefined, directory);
    expect(markup(native)).toBe(markup(react));
}

test('retry before the first assistant message renders without agent or model details', async () => {
    const [, message] = applyRetryOverlay([
        { info: { id: 'prompt', sessionID: sessionId, role: 'user', time: { created } }, parts: [] },
    ], { sessionId, lastIdleAt: null, notice: { message: 'Retrying in 2s', confirmedAt: completed } });
    const { react, native } = await draw({ message, turnGroupingContext: turn, isInActiveTurn: true });
    expect(native.textContent).toContain('Retrying in 2s');
    expect(react.textContent).toContain('Retrying in 2s');
});

test('completed answer includes duration, action buttons and native file pills', async () => {
    const value = { ...assistant(), turnGroupingContext: {
        ...turn, earlierAssistantText: ['Previous step.'],
        changedFiles: [
            { file: 'src/a.ts', additions: 3, deletions: 1 },
            { file: 'src/b.ts', inTurnDiff: false },
            { file: 'src/c.ts' }, { file: 'src/d.ts' }, { file: 'src/e.ts' },
        ],
    } };
    const { react, native, hub } = await draw(value);
    const footer = native.querySelector('[data-message-footer]');
    const nativeOverflow = errorButton(native, '[data-message-footer] > .flex-wrap button[aria-expanded]');
    const reactOverflow = errorButton(react, '[data-message-footer] > .flex-wrap button[aria-expanded]');
    const idleIslands = hub.getSnapshot().filter(({ node }) => !footer?.contains(node)).length;
    const expectFiles = (expanded: boolean) => {
        expect(markup(native)).toBe(markup(react));
        const triggers = [...native.querySelectorAll('[data-message-footer] > .flex-wrap button[data-row-tooltip]')];
        expect(triggers.map((trigger) => trigger.getAttribute('data-row-tooltip'))).toEqual([reactOverflow.getAttribute('aria-label')]);
        expect([...native.querySelectorAll('[data-message-footer] > .flex-wrap button[title]')].map((chip) => chip.getAttribute('title'))).toEqual([
            'src/a.ts', 'src/c.ts', 'src/d.ts', ...(expanded ? ['src/e.ts'] : []),
        ]);
        expect(native.querySelector('[data-message-footer] span[title="src/b.ts"]')).not.toBeNull();
        expect(hub.getSnapshot().filter(({ node }) => footer?.contains(node) && !node.matches('.message-footer__facts, [data-message-action-group]'))).toHaveLength(0);
        expect(hub.getSnapshot().filter(({ node }) => !footer?.contains(node))).toHaveLength(idleIslands);
    };
    expectFiles(false);
    const scroll = spyOn(nativeOverflow, 'scrollIntoView');
    nativeOverflow.focus();
    for (const expanded of [true, false]) {
        await act(async () => {
            reactOverflow.click();
            nativeOverflow.click();
        });
        expectFiles(expanded);
        expect(nativeOverflow.getAttribute('aria-expanded')).toBe(String(expanded));
        expect(document.activeElement === nativeOverflow).toBe(true);
    }
    expect(scroll.mock.calls).toEqual([[{ block: 'nearest', inline: 'nearest' }]]);
    scroll.mockRestore();
    await draw({ ...value, turnGroupingContext: { ...value.turnGroupingContext, changedFiles: value.turnGroupingContext.changedFiles.slice(0, 4) } }, 'default', hub);
    expect(markup(native)).toBe(markup(react));
    expect(nativeOverflow.isConnected).toBe(false);
});

test('the footer names the effort after the model as a fact that drops first', async () => {
    const previous = useConfigStore.getState().providers;
    useConfigStore.setState({ providers: [{
        id: 'openai', name: 'OpenAI', activation: 'enabled', package: 'openai',
        models: [{
            id: 'openai/model-parity', modelID: 'model-parity', providerID: 'openai', name: 'Model Parity',
            capabilities: { tools: true, input: ['text'], output: ['text'] }, variants: [{ id: 'high' }], time: { released: 0 },
            cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }], status: 'active', enabled: true, limit: { context: 0, output: 0 },
        }],
    }] });
    try {
        const { react, native } = await draw(assistant([response], { variant: 'high' }));
        expect(markup(native)).toBe(markup(react));
        const effort = native.querySelector('[data-message-footer] [data-fact-priority="0"]');
        expect(effort?.textContent).toBe('/ high');
        expect(effort?.previousElementSibling?.hasAttribute('data-fact-model')).toBe(true);
    } finally {
        useConfigStore.setState({ providers: previous });
    }
});

test('expanded changed files keep their order and the toggle keeps focus across locale changes', async () => {
    const changedFiles = Array.from({ length: 100 }, (_, index) => ({ file: `src/file-${index}.ts`, additions: 1, deletions: 0 }));
    const value = { ...assistant(), turnGroupingContext: { ...turn, changedFiles } };
    const { native, hub } = await draw(value);
    const overflow = errorButton(native, '[data-message-footer] > .flex-wrap button[aria-expanded]');
    const paths = () => Array.from(native.querySelectorAll('[data-message-footer] button[title]'), (chip) => chip.getAttribute('title'));
    expect(overflow.textContent).toBe('+96');
    expect(paths()).toEqual(changedFiles.slice(0, 4).map(({ file }) => file));
    overflow.focus();
    await act(async () => overflow.click());
    await draw({ ...value, turnGroupingContext: { ...turn, changedFiles: [...changedFiles] } }, 'default', hub);
    const previousLocale = useI18nStore.getState().locale;
    try {
        await act(async () => {
            useI18nStore.getState().setLocale('uk');
            await import('@/lib/i18n/messages/uk');
        });
        expect(overflow.getAttribute('aria-label')).toBe('Показати менше файлів');
        expect(paths()).toEqual(changedFiles.map(({ file }) => file));
        await act(async () => overflow.click());
        expect(overflow.getAttribute('aria-label')).toBe('Інші змінені файли (96)');
        expect(document.activeElement === overflow).toBe(true);
        expect(paths()).toEqual(changedFiles.slice(0, 4).map(({ file }) => file));
    } finally {
        await act(async () => useI18nStore.getState().setLocale(previousLocale));
    }
});

test('only a finished answer offers changed files and routes to the correct turn', async () => {
    const changedFiles = [{ file: 'src/older.ts' }];
    const historical = { ...turn, changedFiles, isLatestTurn: false };
    const value = { ...assistant(), turnGroupingContext: historical };
    const beforeStop = { ...assistant([response], { finish: 'tool-calls' }), turnGroupingContext: historical };
    const { native, hub } = await draw(beforeStop);
    expect(native.querySelector('[title="src/older.ts"]')).toBeNull();
    const oldSession = useSessionUIStore.getState().currentSessionId;
    useSessionUIStore.setState({ currentSessionId: 'other-session' });
    try {
        for (const isLatestTurn of [false, true]) {
            await draw({ ...value, turnGroupingContext: { ...historical, isLatestTurn } }, 'default', hub);
            const chip = errorButton(native, 'button[aria-label="Open src/older.ts"]');
            expect(chip.textContent).toBe('older.ts');
            await act(async () => chip.click());
            expect(useUIStore.getState().pendingTurnDiffFile).toEqual({
                file: 'src/older.ts', sessionId, turnId: isLatestTurn ? undefined : turn.snapshotTurnId, panelSessionId: 'other-session',
            });
        }
        await draw({ ...value, turnGroupingContext: { ...historical, snapshotTurnId: undefined } }, 'default', hub);
        expect(native.querySelector('span[title="src/older.ts"]')?.textContent).toBe('older.ts');
        expect(native.querySelector('button[title="src/older.ts"]')).toBeNull();
    } finally {
        await act(async () => useSessionUIStore.setState({ currentSessionId: oldSession }));
    }
});

test('a historical changed-file chip opens the pinned session diff in VS Code', async () => {
    const patch = '--- a/src/older.ts\n+++ b/src/older.ts\n@@ -1 +1 @@\n-old\n+new\n';
    const getDiff = spyOn(opencodeClient, 'getSessionTurnDiff').mockResolvedValue([{ file: 'src/older.ts', patch, status: 'modified', additions: 1, deletions: 1 }]);
    const opened: unknown[][] = [];
    registerRuntimeAPIs(runtimeApis({ platform: 'vscode', isDesktop: false, isVSCode: true }, {
        openDiff: async (...args) => { opened.push(args); },
        openFile: async () => { throw new Error('Expected the historical diff'); },
    }));
    try {
        const { native } = await draw({ ...assistant(), turnGroupingContext: {
            ...turn, isLatestTurn: false, changedFiles: [{ file: 'src/older.ts' }],
        } }, 'default', undefined, '/project');
        await act(async () => errorButton(native, 'button[aria-label="Open src/older.ts"]').click());
        expect(getDiff.mock.calls).toEqual([[sessionId, { directory: '/project', from: turn.snapshotTurnId, context: FULL_CONTEXT_DIFF_LINES }]]);
        expect(opened).toEqual([['', '/project/src/older.ts', undefined, { line: 1, patch, snapshot: true }]]);
    } finally {
        getDiff.mockRestore();
    }
});
test('streaming answer uses the live phase', async () => {
    const value = streaming('One finished sentence.\n\nThe next starts');
    await compare(value);
    expect(host.querySelector('[data-native] [data-streaming-reply]')?.textContent).toContain('One finished sentence.');
});
test('step actions follow the text without inserting a turn footer', async () => {
    useUIStore.setState({ showSplitAssistantMessageActions: true });
    await compare({ ...assistant([response, tool('bash')], { finish: 'tool-calls' }),
        turnGroupingContext: { ...turn, isLastAssistantInTurn: false } });
});
test('the split image action follows the destination in both renderers', async () => {
    class TestClipboardItem { constructor(readonly items: Record<string, Blob>) {} }
    Object.defineProperty(globalThis, 'isSecureContext', { value: true });
    Object.defineProperty(globalThis, 'ClipboardItem', { value: TestClipboardItem });
    Object.defineProperty(browser.navigator, 'clipboard', { value: { write: async () => undefined } });
    useUIStore.setState({ showSplitAssistantMessageActions: true, imageExportTarget: 'clipboard' });
    const { native, react } = await draw({ ...assistant([response, tool('bash')], { finish: 'tool-calls' }),
        turnGroupingContext: { ...turn, isLastAssistantInTurn: false } });
    const nativeButton = native.querySelector('button[aria-label="Copy as image"]');
    const reactButton = react.querySelector('button[aria-label="Copy as image"]');
    expect(nativeButton?.getAttribute('data-row-tooltip')).toBe('Copy as image');
    expect(reactButton).not.toBeNull();

    await act(async () => useUIStore.setState({ imageExportTarget: 'both' }));
    expect(nativeButton?.getAttribute('data-row-tooltip')).toBe('Save and copy image');
    expect(reactButton?.getAttribute('aria-label')).toBe('Save and copy image');
});
test('each slice keeps its answer range, selection key and footer placement', async () => {
    const value = assistant([text(`${'A paragraph. '.repeat(160)}\n\nSecond paragraph.`)]);
    const boundary = { partId: 'text', offset: 12 * 80 };
    const first = await draw({ ...value, slice: { to: boundary, index: 0, count: 2 } });
    expect(markup(first.native)).toBe(markup(first.react));
    // The transcript builds each slice row as its own view.
    view?.element.remove();
    view?.dispose();
    view = undefined;
    const last = await draw({ ...value, slice: { from: boundary, index: 1, count: 2 } }, 'default', first.hub);
    expect(markup(last.native)).toBe(markup(last.react));
});
test('tool rows keep their order with text', async () => {
    await compare(assistant([tool('read'), text('A comment on the work.', 'lead'), tool('bash'), response]));
});
const reasoningBlock = '[data-reasoning-block-id="reasoning"]';
function reasoningHeader(message: Element) {
    const header = message.querySelector(`${reasoningBlock} > [role="button"]`);
    if (!(header instanceof HTMLElement)) throw new Error('Reasoning header did not render');
    return header;
}

function reasoningIslands(hub: IslandHub, native: Element) {
    const block = native.querySelector(reasoningBlock);
    return hub.getSnapshot().filter(({ node }) => block && (block.contains(node) || node.contains(block))).length;
}

function liveReasoning() {
    return {
        ...assistant([{ ...reasoning, time: { start: created } }], { time: { created }, finish: undefined }),
        isInActiveTurn: true,
        activeStreamingPhase: 'streaming' as const,
    };
}

async function finishReasoningClose(close: () => void | Promise<void>) {
    jest.useFakeTimers();
    try {
        await act(async () => { await close(); });
        await act(async () => { jest.advanceTimersByTime(200); });
    } finally {
        jest.useRealTimers();
    }
}

test('collapsed reasoning shows its cleaned summary without an island', async () => {
    const value = assistant([{ ...reasoning, text: '> **Checking** some `details`.\n> \n> Next line.' }, response]);
    const { react, native, hub } = await draw(value);
    expect(markup(native)).toBe(markup(react));
    const header = reasoningHeader(native);
    expect(header.querySelector('[title]')?.getAttribute('title')).toBe('Checking some details. Next line.');
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(reasoningIslands(hub, native)).toBe(0);
});

test('reasoning opens by keyboard and closes from the body line', async () => {
    const { react, native, hub } = await draw(assistant([reasoning, response]));
    const headers = [reasoningHeader(react), reasoningHeader(native)];
    await act(async () => {
        for (const header of headers) {
            const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
            header.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
            expect(header.getAttribute('aria-controls')).toBeTruthy();
        }
    });
    expect(markup(native)).toBe(markup(react));
    expect(reasoningIslands(hub, native)).toBe(1);
    const body = document.getElementById(headers[1].getAttribute('aria-controls') ?? '');
    expect(body?.textContent).toContain(reasoning.text);
    const line = body?.querySelector('[aria-hidden="true"].absolute.cursor-pointer');
    if (!(line instanceof HTMLElement)) throw new Error('Reasoning body line did not render');
    await finishReasoningClose(() => { line.click(); });
    expect(headers[1].getAttribute('aria-expanded')).toBe('false');
    expect(reasoningIslands(hub, native)).toBe(0);
});

test('streaming reasoning auto-opens and settles back to its native summary', async () => {
    useUIStore.setState({ expandReasoningWhileStreaming: true });
    const { react, native, hub } = await draw(liveReasoning());
    expect(markup(native)).toBe(markup(react));
    expect(reasoningHeader(native).getAttribute('aria-expanded')).toBe('true');
    expect(reasoningHeader(native).querySelector('[data-busy-dots]')).not.toBeNull();
    expect(reasoningIslands(hub, native)).toBe(1);
    await finishReasoningClose(async () => { await draw(assistant([reasoning]), 'default', hub); });
    expect(reasoningHeader(native).getAttribute('aria-expanded')).toBe('false');
    expect(markup(native)).toBe(markup(react));
    expect(reasoningIslands(hub, native)).toBe(0);
});

test('streaming reasoning with auto-expand disabled mounts no hidden body', async () => {
    const { react, native, hub } = await draw(liveReasoning());
    expect(markup(reasoningHeader(native))).toBe(markup(reasoningHeader(react)));
    expect(reasoningHeader(native).getAttribute('aria-expanded')).toBe('false');
    expect(reasoningIslands(hub, native)).toBe(0);
});

test('reopening live reasoning keeps the reader above the end', async () => {
    const { native, hub } = await draw(liveReasoning());
    const header = reasoningHeader(native);
    await act(async () => { header.click(); });
    const selector = `${reasoningBlock} [data-scrollable="true"]`;
    const scroller = native.querySelector<HTMLElement>(selector);
    if (!scroller) throw new Error('Reasoning scroller did not render');
    Object.defineProperties(scroller, {
        clientHeight: { configurable: true, value: 320 },
        scrollHeight: { configurable: true, value: 800 },
    });
    await act(async () => {
        scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -80, bubbles: true }));
        scroller.scrollTop = 120;
        scroller.dispatchEvent(new Event('scroll'));
    });
    await finishReasoningClose(() => { header.click(); });
    await act(async () => { header.click(); });
    expect(native.querySelector<HTMLElement>(selector)?.scrollTop).toBe(120);
    expect(reasoningIslands(hub, native)).toBe(1);
});

test('search reveals only its target and a new request reopens it', async () => {
    const { react, native, hub } = await draw(assistant([reasoning, response]));
    await act(async () => { requestReasoningReveal('another-message'); });
    expect(reasoningHeader(native).getAttribute('aria-expanded')).toBe('false');
    await act(async () => { requestReasoningReveal(messageId); });
    expect(markup(native)).toBe(markup(react));
    const header = reasoningHeader(native);
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(header.getAttribute('aria-controls') ?? '')?.textContent).toContain(reasoning.text);
    const block = header.parentElement;
    if (!block) throw new Error('Reasoning block did not render');
    expect(findTermRanges(block, ['details']).map((range) => range.toString())).toEqual(['details']);
    await act(async () => { header.click(); });
    expect(header.getAttribute('aria-expanded')).toBe('false');
    await act(async () => { requestReasoningReveal(messageId); });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    await act(async () => { requestReasoningReveal(null); });
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(reasoningIslands(hub, native)).toBe(1);
});
test('plain reasoning uses native text', async () => {
    useUIStore.setState({ collapsibleThinkingBlocks: false });
    await compare(assistant([reasoning, response]));
});
const noticeInput = (notice: SessionNotice) => assistant([
    sessionNoticePart({ id: 'notice', sessionID: sessionId, role: 'synthetic', time: { created }, text: notice.text }, notice, messageId, 'before'),
    response,
]);
const requestNotice: SessionNotice = {
    kind: 'pull-request', url: 'https://gitlab.com/acme/app/-/merge_requests/7', number: 7,
    events: ['checks-failed', 'activity', 'queue-removed', 'behind', 'checks-passed', 'conflict', 'merged', 'closed', 'unreadable'],
    failedChecks: ['lint', 'unit'], authors: ['Bob'], queueRemovalReason: 'new commits', text: 'Wake envelope',
};
const details = '> A **Markdown** detail.\n\n- Second line.';
const noticeCases: { name: string; notice: SessionNotice; icon: string; disclosure: boolean }[] = [
    { name: 'plugin', notice: { kind: 'plugin', label: 'Plugin notice', text: details }, icon: 'information', disclosure: true },
    { name: 'restart', notice: { kind: 'restart', text: details }, icon: 'information', disclosure: true },
    { name: 'failed command', notice: { kind: 'command-failed', command: 'build', text: details }, icon: 'error-warning', disclosure: true },
    { name: 'move with a folder', notice: { kind: 'moved', folder: 'C:\\repos\\worktree\\', text: details }, icon: 'information', disclosure: true },
    { name: 'move without a folder', notice: { kind: 'moved', folder: null, text: details }, icon: 'information', disclosure: true },
    { name: 'pull request', notice: requestNotice, icon: 'git-pull-request', disclosure: false },
    { name: 'timer fired', notice: { kind: 'extension-wait', subject: 'Timer', outcome: 'fired', timerMinutes: 5, summary: details, text: 'Wake' }, icon: 'timer', disclosure: false },
    { name: 'wait fired', notice: { kind: 'extension-wait', subject: 'Review', outcome: 'fired', summary: details, text: 'Wake' }, icon: 'timer', disclosure: true },
    { name: 'script wait ended', notice: { kind: 'extension-wait', subject: 'Script', outcome: 'ended', scriptMinutes: 5, summary: details, text: 'Wake' }, icon: 'timer', disclosure: true },
    { name: 'page answered', notice: { kind: 'page-answer', outcome: 'answered', title: 'Schema', summary: 'B', details, text: 'Wake' }, icon: 'survey', disclosure: true },
    { name: 'page declined', notice: { kind: 'page-answer', outcome: 'declined', title: 'Schema', summary: '', details: '', text: 'Wake' }, icon: 'survey', disclosure: false },
    { name: 'page not drawn', notice: { kind: 'page-answer', outcome: 'ui-not-drawn', title: 'Schema', summary: '', details, text: 'Wake' }, icon: 'error-warning', disclosure: true },
    { name: 'lead handover', notice: { kind: 'lead-handover', title: 'Review', text: 'Wake' }, icon: 'lead', disclosure: false },
    { name: 'single lead answer', notice: { kind: 'lead-answer', answers: [{ question: 'Ready?', answer: 'Yes' }], suggestions: [], text: 'Wake' }, icon: 'survey', disclosure: false },
    { name: 'lead reply with suggestions', notice: { kind: 'lead-answer', answers: [{ question: 'Ready?', answer: 'Yes' }], suggestions: [{ item: 'Ship', accepted: true }, { item: 'Wait', accepted: false }], text: 'Wake' }, icon: 'survey', disclosure: true },
    { name: 'codemode completed', notice: { kind: 'codemode', jobID: 'cm_1', state: 'completed', exitCode: 0, output: '```text\nAll green\n```', text: 'Wake' }, icon: 'braces', disclosure: true },
    { name: 'codemode completed non-zero exit', notice: { kind: 'codemode', jobID: 'cm_2', state: 'completed', exitCode: 1, output: '```text\nFailed test\n```', text: 'Wake' }, icon: 'error-warning', disclosure: true },
    { name: 'codemode failed', notice: { kind: 'codemode', jobID: 'cm_3', state: 'error', output: '```text\nTypeError\n```', text: 'Wake' }, icon: 'error-warning', disclosure: true },
    { name: 'codemode stopped', notice: { kind: 'codemode', jobID: 'cm_4', state: 'cancelled', output: '```text\nInterrupted\n```', text: 'Wake' }, icon: 'close-circle', disclosure: true },
    { name: 'codemode shell result with signal, killed reason and full output path', notice: { kind: 'codemode', jobID: 'cm_6', state: 'completed', signal: 'SIGKILL', output: '', shell: { output: 'partial', killed: 'timeout', fullOutputPath: '/tmp/out.log' }, text: 'Wake' }, icon: 'error-warning', disclosure: true },
    { name: 'codemode empty', notice: { kind: 'codemode', jobID: 'cm_5', state: 'completed', output: '', text: 'Wake' }, icon: 'braces', disclosure: false },
];

for (const { name, notice, icon, disclosure } of noticeCases) {
    test(`session notice: ${name} keeps the React markup and needs no idle island`, async () => {
        const { react, native } = await draw(noticeInput(notice));
        expect(markup(native)).toBe(markup(react));
        const row = native.querySelector(`use[href="#oc-${icon}"]`)?.closest('[data-reasoning-block-id], a, div.flex.w-full');
        expect(Boolean(row)).toBe(true);
        expect((row?.closest('[data-oc-island]') ?? row)?.nextElementSibling?.getAttribute('data-message-text-export-source')).toBe('true');
        expect(row?.querySelector('[aria-expanded]')?.getAttribute('aria-expanded')).toBe(disclosure ? 'false' : undefined);
        expect(Boolean(row?.closest('[data-oc-island]'))).toBe(false);
        expect(Boolean(row?.querySelector('[data-oc-island]'))).toBe(false);
    });
}

test('the notice link updates repository terminology and preserves click routing', async () => {
    const { ordered } = useSourceControlProviderRegistry.getState();
    const opened: unknown[][] = [];
    Object.defineProperty(browser, 'open', { value: (...args: unknown[]) => { opened.push(args); return null; } });
    try {
        useSourceControlProviderRegistry.setState({ ordered: [] });
        const value = noticeInput(requestNotice);
        const { native, react } = await draw(value, 'mini-chat');
        const link = native.querySelector('a');
        const oracle = react.querySelector('a');
        if (!link || !oracle) throw new Error('Notice link did not mount');
        expect(link.textContent).toContain('Pull request #7');
        await act(async () => { useSourceControlProviderRegistry.setState({ ordered: [gitlabLikeDescriptor()] }); });
        expect(link.textContent).toContain('Merge request !7');
        expect(markup(native)).toBe(markup(react));
        for (const target of [link, oracle]) {
            for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) {
                const event = new MouseEvent('click', { ...modifier, bubbles: true, cancelable: true });
                target.dispatchEvent(event);
                expect(event.defaultPrevented).toBe(false);
            }
            const event = new MouseEvent('click', { bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            expect(event.defaultPrevented).toBe(true);
        }
        expect(opened.filter(([, , features]) => features === 'noopener,noreferrer')).toEqual([
            [requestNotice.url, '_blank', 'noopener,noreferrer'],
            [requestNotice.url, '_blank', 'noopener,noreferrer'],
        ]);
        expect(Boolean(link.closest('[data-oc-island]'))).toBe(false);
    } finally {
        await act(async () => { useSourceControlProviderRegistry.setState({ ordered }); });
    }
});

test('a notice link retains the React javascript URL guard', async () => {
    const { native, react } = await draw(noticeInput({ ...requestNotice, url: ' \tJaVaScRiPt:\nvoid(0)' }));
    const href = react.querySelector('a')?.getAttribute('href');
    expect(href).toContain('blocked a javascript: URL');
    expect(native.querySelector('a')?.getAttribute('href')).toBe(href);
});

test('a notice disclosure opens by keyboard and its line closes the measured details', async () => {
    const { native, react, hub } = await draw(noticeInput({ kind: 'plugin', label: 'Details', text: details }));
    const idleIslands = hub.getSnapshot().length;
    const row = (parent: Element) => {
        const block = parent.querySelector('[data-reasoning-block-id]');
        const button = block?.querySelector('[role="button"]');
        if (!block || !button) throw new Error('Notice disclosure did not mount');
        return { block, button };
    };
    const rows = [row(native), row(react)];
    let expands = 0;
    native.addEventListener('openchamber:row-expand', () => expands++);
    for (const key of ['Enter', ' ']) {
        await act(async () => {
            for (const { button } of rows) {
                const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                button.dispatchEvent(event);
                expect(event.defaultPrevented).toBe(true);
            }
        });
        for (const { block, button } of rows) {
            expect(button.getAttribute('aria-expanded')).toBe('true');
            const body = document.getElementById(button.getAttribute('aria-controls') ?? '');
            expect(body?.parentElement === block).toBe(true);
            expect(body?.querySelector('[data-scrollable] strong')?.textContent).toBe('Markdown');
        }
        await act(async () => { await delay(260); });
        expect(markup(native)).toBe(markup(react));
        await act(async () => {
            for (const { block } of rows) {
                block.querySelector('.relative.ms-2 > span')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            }
        });
        expect(rows.map(({ button }) => button.getAttribute('aria-expanded'))).toEqual(['false', 'false']);
        await act(async () => { await delay(240); });
        expect(markup(native)).toBe(markup(react));
    }
    expect(expands).toBe(2);
    expect(hub.getSnapshot().length).toBe(idleIslands);
    expect(Boolean(rows[0].block.closest('[data-oc-island]'))).toBe(false);
});
test('the short error notice replaces copy text', async () => {
    const { native, react, hub } = await draw(assistant([], { finish: 'error', error: {
        type: 'APIError', message: 'Something **went wrong** with ~provider~ `src/a.ts`',
    } }));
    expect(markup(native)).toBe(markup(react));
    expect(native.querySelector('.markdown-content strong')?.textContent).toBe('went wrong');
    expect(native.querySelector('.markdown-content')?.textContent).toContain('~provider~');
    expect(native.querySelector('.markdown-content code')?.getAttribute('role')).toBeNull();
    expect(errorIslandCount(native, hub)).toBe(0);
});

function errorIslandCount(native: Element, hub: IslandHub) {
    const error = native.querySelector('.group\\/assistant-text');
    return hub.getSnapshot().filter(({ node }) => error?.contains(node)).length;
}

function errorButton(root: Element, selector: string) {
    const button = root.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) throw new Error('The error disclosure did not mount');
    return button;
}

async function clickDisclosure(react: Element, native: Element, selector: string) {
    await act(async () => {
        errorButton(react, selector).click();
        errorButton(native, selector).click();
    });
    expect(markup(native)).toBe(markup(react));
}

test('a long error reveals full Markdown in its focusable scroller and collapses to the preview', async () => {
    const error = { type: 'APIError', message: `${'A long error. '.repeat(80)}\n\n**Full detail**` };
    const { react, native, hub } = await draw(assistant([], { finish: 'error', error }));
    const selector = '[aria-live="off"] > button';
    expect(markup(native)).toBe(markup(react));
    expect(native.querySelector('.markdown-content')?.textContent).not.toContain('Full detail');
    const idleIslands = errorIslandCount(native, hub);
    await clickDisclosure(react, native, selector);
    const button = errorButton(native, selector);
    const target = document.getElementById(button.getAttribute('aria-controls') ?? '');
    expect(target?.getAttribute('tabindex')).toBe('0');
    expect(target?.querySelector('strong')?.textContent).toBe('Full detail');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await clickDisclosure(react, native, selector);
    expect(errorButton(native, selector).getAttribute('aria-expanded')).toBe('false');
    expect(target?.hasAttribute('tabindex')).toBe(false);
    expect(native.querySelector('.markdown-content')?.textContent).not.toContain('Full detail');
    expect(errorIslandCount(native, hub)).toBe(0);
    expect(idleIslands).toBe(0);
});

test('response disclosure shows formatted JSON or literal text and unmounts its scroller when closed', async () => {
    const message = 'Request failed';
    const value = (body: string) => assistant([], { finish: 'error', error: { type: 'APIError', message, response: { body } } });
    const { react, native, hub } = await draw(value(' { "failure": true } '));
    const selector = '.ps-7 > button';
    expect(markup(native)).toBe(markup(react));
    const idleIslands = errorIslandCount(native, hub);
    await clickDisclosure(react, native, selector);
    expect(native.querySelector('pre')?.textContent).toBe('{\n  "failure": true\n}');
    const updated = await draw(value('<strong>Provider text</strong>'), 'default', hub);
    expect(markup(updated.native)).toBe(markup(updated.react));
    expect(native.querySelector('pre')?.textContent).toBe('<strong>Provider text</strong>');
    await clickDisclosure(react, native, selector);
    expect(native.querySelector('pre')).toBeNull();
    expect(errorIslandCount(native, hub)).toBe(0);
    expect(idleIslands).toBe(0);
});
test('a cached transcript record keeps the same rendered answer actions', async () => {
    const value = assistant();
    markCachedTranscript([value.message]);
    await compare(value);
});
test('an answer pinned into context shows the pressed action', async () => {
    useGlobalSessionsStore.setState({ entityById: new Map(sessions).set(sessionId, {
        id: sessionId, projectID: 'project', directory: '/project', title: 'Parity',
        cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created, updated: completed },
        metadata: { openchamber: { context_obligatory_messages: [{ id: messageId, createdAt: created, role: 'assistant' }] } },
    }) });
    // Opening a session gives the column the folder of this record.
    await compare(assistant(), undefined, '/project');
    expect(host.querySelector('[data-native] [data-message-footer] button[aria-pressed="true"]')).not.toBeNull();
});
test('selected answer keeps its checkbox and highlight mark as direct children', async () => {
    useMessageSelectionStore.getState().begin(sessionId, 'answer:prompt');
    const { native, react } = await draw(assistant());
    expect(markup(native)).toBe(markup(react));
    expect(native.querySelector('[data-message-select-unit] > [data-message-selection-mark="selected"] [role="checkbox"]')).not.toBeNull();
});
test('mobile puts answer actions behind the sheet button', async () => {
    browser.happyDOM.setViewport({ width: 390, height: 800 });
    Object.defineProperty(browser.navigator, 'maxTouchPoints', { configurable: true, value: 1 });
    const { react, native, hub } = await draw(assistant());
    expect(markup(native)).toBe(markup(react));
    const button = host.querySelector('[data-native] [data-message-footer] button[data-message-action-group]');
    if (!(button instanceof HTMLButtonElement)) throw new Error('The mobile sheet button did not mount');
    await act(async () => { button.click(); });
    expect(document.querySelector('#mobile-overlay-root [role="dialog"]')?.getAttribute('aria-label')).toBe(button.getAttribute('aria-label'));
    expect(hub.getOverlaySnapshot().length).toBe(1);
});
function desktopPointer() {
    Object.defineProperty(browser, '__OPENCHAMBER_ELECTRON__', { value: { runtime: 'electron' } });
    let coarse = true;
    const match = browser.matchMedia.bind(browser);
    browser.matchMedia = (query) => {
        const media = match(query);
        if (query === '(pointer: coarse)' || query === '(hover: none)') Object.defineProperty(media, 'matches', { value: coarse });
        return media;
    };
    return async (next: boolean) => {
        coarse = next;
        await act(async () => {
            window.dispatchEvent(new Event('resize'));
            await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
        });
    };
}

const compactTrigger = '[data-message-footer] button[data-message-action-group]';
for (const renderer of ['react', 'native'] as const) {
    test(`${renderer} drops the open menu when leaving the compact footer`, async () => {
        const setCoarse = desktopPointer();
        const container = (await draw(assistant()))[renderer];
        const button = container.querySelector<HTMLButtonElement>(compactTrigger);
        if (!button) throw new Error('Missing compact footer trigger');
        await act(async () => { button.click(); });
        expect(document.querySelector('[role="menu"]')).not.toBeNull();
        await setCoarse(false);
        expect(button.isConnected).toBe(false);
        expect(document.querySelector('[role="menu"]')).toBeNull();
        await setCoarse(true);
        expect(container.querySelector(compactTrigger)).not.toBeNull();
        expect(document.querySelector('[role="menu"]')).toBeNull();
    });
    test(`${renderer} compact keyboard menu keeps its trigger and focus across redraws`, async () => {
        desktopPointer();
        const fixture = await draw(assistant());
        const button = fixture[renderer].querySelector<HTMLButtonElement>(compactTrigger);
        if (!button) throw new Error('Missing compact footer trigger');
        await act(async () => { button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', isComposing: true, bubbles: true })); });
        expect(document.querySelector('[role="menu"]')).toBeNull();
        for (const key of ['ArrowDown', 'ArrowUp', 'n', 'p']) {
            button.focus();
            await act(async () => { button.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: key.length === 1, isComposing: key === 'p', bubbles: true, cancelable: true })); });
            const menu = document.querySelector('[role="menu"]');
            if (!menu) throw new Error('Missing keyboard menu');
            const items = menu.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])');
            const target = items[key === 'ArrowUp' || key === 'p' ? items.length - 1 : 0];
            expect(document.activeElement === target).toBe(true);
            await draw(assistant(), 'default', fixture.hub);
            expect(button.getAttribute('aria-haspopup')).toBe('menu');
            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(button.getAttribute('aria-controls')).toBe(menu.id);
            expect(document.activeElement === target).toBe(true);
            await act(async () => { target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
            await act(async () => { await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve())); });
            expect(document.querySelector('[role="menu"]')).toBeNull();
            expect(button.getAttribute('aria-expanded')).toBe('false');
            expect(button.hasAttribute('aria-controls')).toBe(false);
            expect(document.activeElement === button).toBe(true);
        }
    });
    for (const input of ['mouse', 'keyboard', 'touch'] as const) {
        test(`${renderer} compact desktop footer opens the correct actions for ${input} on a coarse pointer device`, async () => {
            desktopPointer();
            const container = (await draw(assistant()))[renderer];
            const button = container.querySelector<HTMLButtonElement>(compactTrigger);
            if (!button) throw new Error('Missing compact footer trigger');
            await act(async () => {
                if (input === 'keyboard') button.click();
                else button.dispatchEvent(Object.assign(new MouseEvent('click', { bubbles: true, detail: 1 }), { pointerType: input }));
            });
            const menu = document.querySelector('[role="menu"]');
            const sheet = document.querySelector('#mobile-overlay-root [role="dialog"]');
            expect(input === 'touch' ? menu : sheet).toBeNull();
            const actions = input === 'touch' ? sheet : menu;
            expect(button.getAttribute('aria-haspopup')).toBe(input === 'touch' ? 'dialog' : 'menu');
            expect(button.getAttribute('aria-expanded')).toBe('true');
            expect(actions?.textContent).toContain('Copy answer');
            expect(actions?.textContent).toContain('Fork from here');
        });
    }
}
test('tablet uses the same sheet trigger as the React footer', async () => {
    browser.happyDOM.setViewport({ width: 900, height: 1100 });
    Object.defineProperty(browser.navigator, 'maxTouchPoints', { configurable: true, value: 1 });
    await compare(assistant());
    expect(host.querySelector('[data-native] [data-message-footer] button[data-message-action-group]')?.tagName).toBe('BUTTON');
});
test('a completed text answer mounts no controls island and opens its branch menu only on demand', async () => {
    const { react, native, hub } = await draw(assistant());
    expect(markup(native)).toBe(markup(react));
    expect(hub.getOverlaySnapshot().length).toBe(0);
    expect(hub.getSnapshot().length).toBe(0);
    const branch = native.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
    if (!branch) throw new Error('Branch trigger did not mount');
    expect(branch.getAttribute('data-row-tooltip')).toBe(branch.getAttribute('aria-label'));
    const old = useSessionUIStore.getState().forkAfterMessage;
    const calls: [string, string][] = [];
    useSessionUIStore.setState({ forkAfterMessage: async (session, message) => { calls.push([session, message]); } });
    try {
        await act(async () => { branch.click(); });
        expect(hub.getOverlaySnapshot().length).toBe(1);
        const item = document.querySelector<HTMLElement>('[role="menuitem"]');
        if (!item) throw new Error('Branch menu did not render');
        await act(async () => { item.focus(); item.click(); });
        expect(calls).toEqual([[sessionId, messageId]]);
        expect(hub.getOverlaySnapshot().length).toBe(0);
        await act(async () => { await new Promise<void>((resolve) => requestAnimationFrame(() => resolve())); });
        expect(document.activeElement === branch).toBe(true);
        expect(hub.getSnapshot().length).toBe(0);
    } finally {
        useSessionUIStore.setState({ forkAfterMessage: old });
    }
});
test('copy, copy turn and copy link use the same clipboard payloads as the React actions', async () => {
    useUIStore.setState({ showSplitAssistantMessageActions: true });
    const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    try {
        const value = { ...assistant([text('A finished step.')], { finish: 'tool-calls' }), turnGroupingContext: { ...turn, isLastAssistantInTurn: false } };
        const { react, native, hub } = await draw(value);
        for (const side of [react, native]) {
            await act(async () => { errorButton(side, 'button[aria-label="Copy link"]').click(); });
            await act(async () => { errorButton(side, 'button[aria-label="Copy message text"]').click(); });
        }
        expect(write.mock.calls.slice(0, 2)).toEqual(write.mock.calls.slice(2, 4));
        for (const side of [react, native]) {
            const link = errorButton(side, 'button[aria-label="Copy link"]');
            expect(link.querySelector('use')?.getAttribute('href')).toBe('#oc-check');
            expect(link.parentElement?.querySelector('[role="status"]')?.textContent).toBe('Link copied');
        }
        expect(write.mock.calls[1]).toEqual(['A finished step.']);
        const final = { ...assistant([text('Final answer.')]), turnGroupingContext: { ...turn, earlierAssistantText: ['A finished step.'] } };
        await draw(final, 'default', hub);
        for (const side of [react, native]) await act(async () => { errorButton(side, '[data-message-footer] button[aria-label="Copy message text"]').click(); });
        expect(write.mock.calls.slice(4)).toEqual([['A finished step.\n\nFinal answer.'], ['A finished step.\n\nFinal answer.']]);
        expect(native.querySelector('button[data-visible="true"] use')?.getAttribute('href')).toBe('#oc-check');
    } finally { write.mockRestore(); }
});
test('copy prefers answer text over a stop or error notice', async () => {
    const write = spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    try {
        const stopped = {
            ...assistant([text('Partial answer.')], { finish: 'error', error: { type: 'MessageAbortedError', message: 'aborted' } }),
            turnGroupingContext: { ...turn, earlierAssistantText: ['Earlier step.'] },
        };
        const { react, native } = await draw(stopped);
        for (const side of [react, native]) await act(async () => { errorButton(side, '[data-message-footer] button[aria-label="Copy message text"]').click(); });
        expect(write.mock.calls).toEqual([['Earlier step.\n\nPartial answer.'], ['Earlier step.\n\nPartial answer.']]);
    } finally { write.mockRestore(); }
});
test('the branch trigger opens at either end of the menu and does not steal outside focus', async () => {
    const { native, hub } = await draw(assistant());
    const branch = errorButton(native, 'button[aria-haspopup="menu"]');
    const pin = errorButton(native, 'button[aria-pressed]');
    for (const key of ['ArrowDown', 'ArrowUp']) {
        await act(async () => {
            branch.focus();
            branch.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        });
        expect(hub.getOverlaySnapshot().length).toBe(1);
        const items = document.querySelectorAll('[role="menuitem"]');
        expect(document.activeElement === items[key === 'ArrowUp' ? items.length - 1 : 0]).toBe(true);
        await act(async () => {
            pin.focus();
            branch.click();
        });
        expect(hub.getOverlaySnapshot().length).toBe(0);
        expect(document.activeElement === pin).toBe(true);
    }
});
test('more actions selects the answer and sends the latest message to a guest', async () => {
    const previous = useGuestsStore.getState();
    useGuestsStore.setState({ runtimeKey: getRuntimeKey(), guests: [{ id: 'test-export', name: 'Test export', icon: 'apps',
        backgroundEntry: 'bg.html', capabilities: { requested: [], granted: [] },
        actions: [{ id: 'export', where: 'message', mode: 'background', roles: ['assistant'], label: 'Export answer' }],
    }] });
    try {
        const { react, native, hub } = await draw(assistant());
        expect(markup(native)).toBe(markup(react));
        const open = async () => { await act(async () => { errorButton(native, 'button[aria-label="More actions"]').click(); }); };
        const select = async (label: string) => {
            const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) => entry.textContent === label);
            if (!item) throw new Error(`No menu entry for ${label}`);
            await act(async () => { item.click(); });
        };
        await open();
        await select('Select messages');
        expect(native.querySelector('[data-message-selection-mark="selected"] [role="checkbox"]')?.getAttribute('aria-checked')).toBe('true');
        await act(async () => { useMessageSelectionStore.getState().end(); });
        await open();
        await draw(assistant([text('Updated answer')]), 'default', hub);
        await select('Export answer');
        const request = useGuestActionHostStore.getState().requests[0];
        expect(request?.item).toMatchObject({ kind: 'message', action: 'export', messageId, text: 'Updated answer' });
    } finally {
        useGuestActionHostStore.getState().requests.forEach((request) => request.complete({ ok: true }));
        useGuestsStore.setState(previous);
    }
});
test('the native context pin writes the assistant identity and updates the pressed state', async () => {
    const session = { id: sessionId, projectID: 'project', directory: '/project', title: 'Parity', cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created, updated: completed }, metadata: {} };
    const getSession = spyOn(opencodeClient, 'getSession').mockResolvedValue(session);
    const oldFetch = globalThis.fetch;
    const writes: unknown[] = [];
    globalThis.fetch = async (source: Request | string | URL, init?: RequestInit) => {
        const url = source instanceof Request ? source.url : String(source);
        if (!url.includes('/metadata/compare-and-set')) return oldFetch(source, init);
        const data = source instanceof Request ? await source.json() : JSON.parse(String(init?.body));
        writes.push(data);
        return Response.json({ conflict: false, metadata: data.patch });
    };
    try {
        useGlobalSessionsStore.setState({ entityById: new Map(sessions).set(sessionId, session) });
        const { native } = await draw(assistant());
        const pin = errorButton(native, 'button[aria-pressed="false"]');
        await act(async () => { pin.click(); });
        expect(writes).toEqual([{ expected: {}, patch: { openchamber: { context_obligatory_messages: [
            { id: messageId, createdAt: created, role: 'assistant', sessionID: sessionId },
        ] } } }]);
        expect(pin.getAttribute('aria-pressed')).toBe('true');
    } finally {
        globalThis.fetch = oldFetch;
        getSession.mockRestore();
    }
});
test('peek omits the turn footer', async () => {
    await compare(assistant(), 'peek');
    expect(host.querySelector('[data-native] [data-message-footer]')).toBeNull();
});
test('VS Code omits the pin and keeps its desktop actions', async () => {
    registerRuntimeAPIs(runtimeApis({ platform: 'vscode', isDesktop: false, isVSCode: true }));
    await compare(assistant());
    const actions = host.querySelector('[data-native] [data-message-footer] [data-message-action-group]');
    expect(actions?.tagName).toBe('DIV');
    expect(actions?.querySelector('[aria-pressed]')).toBeNull();
});
test('streamed growth mutates only the answer text and never reveals a shorter snapshot', async () => {
    const oldText = 'First completed paragraph.\n\nIn progress';
    const expanded = 'First completed paragraph.\n\nSecond completed paragraph.\n\nIn progress';
    let observer: MutationObserver | undefined;
    try {
        const { native, hub } = await draw(streaming(oldText));
        const target = native.querySelector('[data-streaming-reply]');
        if (!target) throw new Error('The streaming part did not mount');
        const updates: MutationRecord[] = [];
        const emitted = new Promise<MutationRecord[]>((resolve) => {
            observer = new MutationObserver((records) => {
                updates.push(...records);
                if (target.textContent?.includes('Second completed paragraph.')) resolve(updates);
            });
            observer.observe(native, { subtree: true, attributes: true, childList: true, characterData: true });
        });
        await draw(streaming(expanded), 'default', hub);
        await act(async () => {
            const mutations = await emitted;
            expect(mutations.length).toBeGreaterThan(0);
            expect(mutations.every((mutation) => target.contains(mutation.target))).toBe(true);
        });
        const revealed = target.textContent;
        await draw(streaming('Short.\n\nStill growing'), 'default', hub);
        expect(target.textContent).toBe(revealed);

        const finalText = `${expanded} and then settled.`;
        const final = streaming(finalText);
        await draw({ ...final, message: { ...final.message, parts: [tool('read'), text(finalText)] } },
            'default', hub);
        expect(target.hasAttribute('data-streaming-reply')).toBe(false);
        expect(target.textContent).toContain('and then settled.');
    } finally {
        observer?.disconnect();
    }
});
