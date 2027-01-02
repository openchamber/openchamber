import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import type { RuntimeAPIs } from '@/lib/api/types';
import { useWorkflowRunsStore } from '@/lib/workflows/store';
import type { WorkflowRun } from '@/lib/workflows/model';
import { I18nProvider } from '@/lib/i18n';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { AssistantMessage, Part, ToolPart } from '@/lib/opencode/model';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useUIStore } from '@/stores/useUIStore';
import { SyncProvider } from '@/sync/sync-context';
import { ChatColumnSessionContext } from '../../../chatColumnSession';
import { projectTurnRecords } from '../../../lib/turns/projectTurnRecords';
import { buildTimelineRows, deepExpansionKey } from '../../../lib/turns/timelineRows';
import type { ChatMessageEntry } from '../../../lib/turns/types';
import { loadMarkdownRendererModule } from '../../../markdownRendererLoader';
import { createLiveTailStore } from '../../../timeline/liveTailStore';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import type { RenderRow, TurnEntry } from '../../../timeline/types';
import { canonicalChildren } from '../canonicalHtml';
import { dropTooltipWiring, withLiveButtons } from '../testing/parity';
import { IslandHost } from '../IslandHost';
import { TranscriptSelectionMenu } from '../TranscriptSelectionMenu';
import { IslandHub } from '../islandHub';
import { NativeRowRenderer } from '../nativeRowRenderer';
import { useNativeContext } from '../useNativeContext';
import { RowView } from './rowView';

const unavailable = (): never => { throw new Error('Unexpected runtime API call'); };
const runtime: RuntimeAPIs = {
    runtime: { platform: 'web', isDesktop: false, isVSCode: false },
    get terminal() { return unavailable(); },
    get git() { return unavailable(); },
    files: { listDirectory: unavailable, search: unavailable, createDirectory: unavailable },
    get settings() { return unavailable(); },
    get notifications() { return unavailable(); },
    get sourceControl() { return unavailable(); },
};
const theme = getDefaultTheme(false);
const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
    setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable,
    deleteImportedTheme: unavailable,
    themeMode: 'light', setThemeMode: unavailable, lightThemeId: theme.metadata.id, darkThemeId: getDefaultTheme(true).metadata.id,
    setLightThemePreference: unavailable, setDarkThemePreference: unavailable,
};
const sdk = OpenCode.make({
    baseUrl: 'http://localhost',
    fetch: async (request) => new URL(String(request)).pathname.includes('event')
        ? new Response(new ReadableStream({}), { headers: { 'Content-Type': 'text/event-stream' } })
        : Response.json([]),
});
const sessionId = 'fold-parity';
const directory = '/project';
const noop = () => {};
const created = 1_700_000_000_000;
const completed = created + 100;
const text = (messageID: string, content: string): Part => ({
    type: 'text', id: `${messageID}-text`, sessionID: sessionId, messageID, text: content, time: { start: created, end: completed },
});
function read(messageID: string, index = 0): ToolPart {
    const id = `${messageID}-read-${index}`;
    return { type: 'tool', tool: 'read', id, callID: id, sessionID: sessionId, messageID, state: {
        status: 'completed', input: { filePath: `/project/file-${index}.ts` }, output: 'ok', time: { start: created, end: completed },
    } };
}
function page(messageID: string): ToolPart {
    const id = `page-${messageID}`;
    return { type: 'tool', tool: 'openchamber_render', id, callID: id, sessionID: sessionId, messageID, state: {
        status: 'completed',
        input: { action: 'render.page', parameters: { html: '<p>Preview</p>', title: `Page ${messageID}` } },
        output: '{}', metadata: { openchamber: { ok: true } }, time: { start: created, end: completed },
    } };
}
function assistant(id: string, parts: Part[], finish: AssistantMessage['finish'] = 'tool-calls', error?: AssistantMessage['error']): ChatMessageEntry {
    return {
        info: { id, sessionID: sessionId, role: 'assistant', agent: 'build', providerID: 'provider', modelID: 'model',
            time: { created, completed }, finish, error },
        parts,
    };
}
const step = (index: number) => assistant(`step-${index}`, [text(`step-${index}`, `Checking step ${index}.`), read(`step-${index}`, index)]);
const prompt: ChatMessageEntry = { info: { id: 'prompt', sessionID: sessionId, role: 'user', time: { created } }, parts: [text('prompt', 'Run the checks.')] };
const final = assistant('answer', [read('answer'), text('answer', 'All checks passed.')], 'stop');
const entryOf = (messages: ChatMessageEntry[], hasLaterAssistant = false): TurnEntry => ({
    kind: 'turn', key: 'turn', isLastTurn: !hasLaterAssistant, hasLaterAssistant, turn: projectTurnRecords([prompt, ...messages]).turns[0],
});

let browser: Window;
let root: Root;
let host: HTMLDivElement;
let native: HTMLDivElement;
let hub: IslandHub;
let saved: Map<string, PropertyDescriptor | undefined>;
let previousSettings: ReturnType<typeof useUIStore.getState>;
const built = new Map<string, { view: RowView; node: HTMLElement }>();

// The fixtures were captured with message times rendered in UTC.
process.env.TZ = 'UTC';

beforeAll(async () => {
    await loadMarkdownRendererModule();
    await import('../../../message/ToolOutputDialog');
});
beforeEach(() => {
    browser = new Window({ url: 'http://localhost/', settings: { device: { prefersReducedMotion: 'no-preference' } } });
    const globals = {
        window: browser, document: browser.document, navigator: browser.navigator, customElements: browser.customElements,
        localStorage: browser.localStorage, HTMLElement: browser.HTMLElement, HTMLAnchorElement: browser.HTMLAnchorElement,
        HTMLButtonElement: browser.HTMLButtonElement, HTMLIFrameElement: browser.HTMLIFrameElement, SVGElement: browser.SVGElement,
        Node: browser.Node, Text: browser.Text, NodeList: browser.NodeList, Element: browser.Element, DOMRect: browser.DOMRect,
        DOMMatrixReadOnly: browser.DOMMatrixReadOnly, Event: browser.Event, CustomEvent: browser.CustomEvent,
        MouseEvent: browser.MouseEvent, KeyboardEvent: browser.KeyboardEvent, Range: browser.Range,
        DOMParser: browser.DOMParser, XMLSerializer: browser.XMLSerializer,
        MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
        IntersectionObserver: browser.IntersectionObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
        requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
        cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
        fetch: async (input: Request | string | URL) => {
            const pathname = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname;
            if (pathname === '/api/session-warming') return Response.json({ revision: 0, enabled: false, minutes: 60, sessions: [] });
            if (pathname.endsWith('/home')) return Response.json({ home: '/home/test' });
            return Response.json([]);
        },
    };
    saved = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    previousSettings = useUIStore.getState();
    useUIStore.setState({ showReasoningTraces: true, showSplitAssistantMessageActions: false, userMessageRenderingMode: 'plain' });
    host = document.createElement('div');
    native = document.createElement('div');
    document.body.append(host, native);
    hub = new IslandHub();
    root = createRoot(host);
});
afterEach(async () => {
    await act(async () => {
        for (const row of built.values()) row.view.dispose();
        built.clear();
        root.unmount();
    });
    useUIStore.setState(previousSettings);
    await browser.happyDOM.abort();
    for (const [key, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
    }
});

let readContext: (() => ReturnType<typeof useNativeContext>) | undefined;
let conversationOnlyRewind: boolean | undefined = true;
function CaptureContext() {
    const nativeContext = useNativeContext(hub, sessionId, directory);
    const context = { ...nativeContext, conversationOnlyRewind };
    readContext = () => context;
    return <IslandHost hub={hub} />;
}

type DrawOptions = { expansion?: boolean; onToggle?: (id: string) => void; conversationOnlyRewind?: boolean | null };
const rowEnvironment = (options: DrawOptions = {}, streamingTailKey: string | null = null): TimelineRowContextValue => ({
    turnExpansion: new Map(options.expansion === undefined ? [] : [['prompt', options.expansion]]),
    onToggleTurnActivity: options.onToggle ?? noop, shouldAnimateUserMessage: () => false, onUserAnimationConsumed: noop,
    streamingTailKey, liveTail: createLiveTailStore(), sessionIsWorking: false,
    activeStreamingMessageId: null, activeStreamingPhase: null,
});
async function drawRows(rows: RenderRow[], options: DrawOptions = {}) {
    conversationOnlyRewind = options.conversationOnlyRewind === null ? undefined : options.conversationOnlyRewind ?? true;
    const env = rowEnvironment(options);
    await act(async () => root.render(
        <RuntimeAPIContext.Provider value={runtime}>
            <SyncProvider sdk={sdk} directory={directory}>
                <ThemeSystemContext.Provider value={themeContext}>
                    <I18nProvider>
                        <ChatColumnSessionContext.Provider value={{ sessionId, directory }}>
                            <CaptureContext />
                            <TranscriptSelectionMenu scroller={native} sessionKey={sessionId} />
                        </ChatColumnSessionContext.Provider>
                    </I18nProvider>
                </ThemeSystemContext.Provider>
            </SyncProvider>
        </RuntimeAPIContext.Provider>,
    ));
    const context = readContext?.();
    if (!context) throw new Error('Test context did not mount');
    await act(async () => {
        const remaining = new Set(built.keys());
        for (const row of rows) {
            remaining.delete(row.key);
            const previous = built.get(row.key);
            if (previous) previous.view.update(row, env, context);
            else {
                const node = document.createElement('div');
                native.append(node);
                built.set(row.key, { node, view: new RowView(node, row, env, context) });
            }
        }
        for (const key of remaining) {
            const stale = built.get(key);
            stale?.view.dispose();
            stale?.node.remove();
            built.delete(key);
        }
        hub.commit();
    });
}

function rowsOf(entry: TurnEntry, expanded?: boolean, working = false) {
    return buildTimelineRows([entry], {
        working, expandedTurns: new Map(expanded === undefined ? [] : [[entry.turn.turnId, expanded]]), showReasoningTraces: true,
    }, []).filter((row) => row.kind !== 'turn-head');
}

function normalized(node: HTMLElement) {
    const copy = node.cloneNode(true);
    if (!(copy instanceof HTMLElement)) throw new Error('Expected an HTML fixture');
    for (const anchor of copy.querySelectorAll('[data-oc-island]')) anchor.replaceWith(...anchor.childNodes);
    for (const element of copy.querySelectorAll('*')) {
        dropTooltipWiring(element);
        for (const name of element.getAttributeNames()) {
            const value = element.getAttribute(name);
            if (value === null) continue;
            let normal = value.replace(/(?:«r[a-z0-9]+»|:[rR][a-z0-9]+:|_[rR]_[a-z0-9]+_)/g, 'react-id');
            if (name === 'style') normal = normal.replace(/\s*:\s*/g, ':').replace(/\s*;\s*/g, ';').replace(/;$/, '');
            if (normal !== value) element.setAttribute(name, normal);
        }
    }
    return canonicalChildren(copy);
}

function compareMarkup(slug: string) {
    const fixture = readFileSync(new URL(`./__fixtures__/turnFold.parity/${slug}.html`, import.meta.url), 'utf8');
    const expected = fixture.slice(fixture.indexOf('\n') + 1, -1);
    const actual = document.createElement('div');
    for (const row of native.children) actual.append(...[...row.childNodes].map((node) => node.cloneNode(true)));
    expect(normalized(actual).replaceAll('><', '>\n<')).toBe(withLiveButtons(expected));
}

for (const callCount of [1, 4]) test(`a script keeps its summary with ${callCount} nested calls`, async () => {
    const messageId = 'script';
    const id = 'execute-call';
    const actions = ['session.send', 'session.send', 'lead.brief', 'wait.start'];
    const summaries = ['Sent a prompt', 'Sent a prompt ×2', 'Sent a prompt ×2, Lead brief', 'Sent a prompt ×2, Lead brief, Waiting'];
    let original: Element | undefined;
    let headerClass: string | null | undefined;
    for (let step = 1; step <= callCount + 1; step++) {
        const done = step > callCount;
        const count = Math.min(step, callCount);
        const input = { code: '/* Code Mode script */' };
        const metadata = { toolCalls: actions.slice(0, count).map((action, index) => {
            const completed = done || index < count - 1;
            const call = {
                tool: 'openchamber', status: completed ? 'completed' : 'running',
                input: { action, parameters: { prompt: 'A nested call argument' } },
            };
            return completed ? { ...call, metadata: { openchamber: { schemaVersion: 1, action, ok: true } } } : call;
        }) };
        const part: ToolPart = {
            type: 'tool', tool: 'execute', id, callID: id, sessionID: sessionId, messageID: messageId,
            state: done
                ? { status: 'completed', input, metadata, output: 'Done', time: { start: created, end: completed } }
                : { status: 'running', input, metadata, time: { start: created } },
        };
        await drawRows(rowsOf(entryOf([assistant(messageId, [part])]), undefined, !done));
        const rows = native.querySelectorAll('[role="button"]');
        expect(rows).toHaveLength(1);
        original ??= rows[0];
        headerClass ??= rows[0].getAttribute('class');
        expect(rows[0]).toBe(original);
        expect(rows[0].getAttribute('class')).toBe(headerClass);
        expect(rows[0].textContent).toContain(count === 1 ? 'OpenChamber' : 'Actions');
        if (!done && count > 1) expect(rows[0].textContent).toContain('Running');
        expect(rows[0].querySelector('[title^="Sent a prompt"]')?.textContent).toBe(summaries[count - 1]);
        expect(rows[0].textContent).not.toContain('A nested call argument');
        expect(rows[0].getAttribute('aria-expanded')).toBe('false');
    }
});

test('a running script names its current call and stays open only when the reader opened it', async () => {
    const id = 'execute-opened';
    const draw = async (done: boolean) => {
        const tools = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'];
        const input = { code: '/* Code Mode script */' };
        const metadata = { toolCalls: tools.map((tool, index) => ({ tool, status: done || index < tools.length - 1 ? 'completed' : 'running', input: {} })) };
        const part: ToolPart = {
            type: 'tool', tool: 'execute', id, callID: id, sessionID: sessionId, messageID: id,
            state: done
                ? { status: 'completed', input, metadata, output: 'Done', time: { start: created, end: completed } }
                : { status: 'running', input, metadata, time: { start: created } },
        };
        await drawRows(rowsOf(entryOf([assistant(id, [part])]), undefined, !done));
        const row = native.querySelector<HTMLElement>('[role="button"][aria-expanded]');
        if (!row) throw new Error('No script row');
        return row;
    };
    const row = await draw(false);
    expect(row.getAttribute('aria-expanded')).toBe('false');
    expect(row.textContent).toContain('Alpha, Beta, Gamma, Zeta, +2 more');
    await act(async () => row.click());
    expect(row.getAttribute('aria-expanded')).toBe('true');
    expect((await draw(true)).getAttribute('aria-expanded')).toBe('true');
    expect(row.textContent).toContain('Alpha, Beta, Gamma, Delta, +2 more');
});


test('an opened header lists the steps and an explicitly closed one hides them', async () => {
    const entry = entryOf([step(0), step(1)]);
    const header = () => native.querySelector('[data-live-turn-activity] button');
    await drawRows(rowsOf(entry, true), { expansion: true });
    expect(header()?.getAttribute('aria-expanded')).toBe('true');
    expect(native.textContent).toContain('Checking step 0.');
    await drawRows(rowsOf(entry, false), { expansion: false });
    expect(header()?.getAttribute('aria-expanded')).toBe('false');
    expect(native.textContent).not.toContain('Checking step 0.');
    const next = entryOf([step(0), step(1), step(2)]);
    await drawRows(rowsOf(next, false), { expansion: false });
    expect(header()?.getAttribute('aria-expanded')).toBe('false');
    expect(native.textContent).not.toContain('Checking step 2.');
});

test('a failed turn keeps its failed step in view', async () => {
    await drawRows(rowsOf(entryOf([assistant('stopped', [text('stopped', 'I ran the checks.'), read('stopped')], 'error', { type: 'aborted', message: 'Stopped' })])));
    expect(native.textContent).toContain('I ran the checks.');
});

test('ungrouped prompts and timeline notices use the old top-level markup', async () => {
    const notice: ChatMessageEntry = { info: { id: 'notice', sessionID: sessionId, role: 'compaction',
        time: { created }, status: 'completed', reason: 'auto', summary: '' }, parts: [] };
    const userRow: RenderRow = { kind: 'ungrouped', key: 'user', entry: { kind: 'ungrouped', key: 'user', message: prompt, isFirstRow: true } };
    const noticeRow: RenderRow = { kind: 'ungrouped', key: 'notice', entry: { kind: 'ungrouped', key: 'notice', message: notice, isFirstRow: false } };
    await drawRows([userRow, noticeRow]);
    compareMarkup('ungrouped-prompt-and-notice');
});

const headRows = (entry: TurnEntry) => buildTimelineRows([entry], {
    expandedTurns: new Map(), showReasoningTraces: true,
}, []).filter((row) => row.kind === 'turn-head');

test('a session notice waiting before the first step stays in the turn head', async () => {
    const notice: ChatMessageEntry = {
        info: { id: 'waiting', sessionID: sessionId, role: 'synthetic', time: { created: created + 1 }, text: 'wait', description: 'Waiting for quota reset' },
        parts: [],
    };
    const turn = projectTurnRecords([prompt, notice]).turns[0];
    expect(turn.waitingNotices?.map((message) => message.info.id)).toEqual(['waiting']);
    await drawRows(headRows({ kind: 'turn', key: 'turn', isLastTurn: true, turn }));
    expect(native.querySelector('[data-turn-id] [data-notice-row]') !== null).toBe(true);
});

test('updating a sticky prompt keeps focus inside it', async () => {
    useUIStore.setState({ stickyUserHeader: true });
    const first = { kind: 'turn' as const, key: 'turn', isLastTurn: true, turn: projectTurnRecords([prompt, step(0)]).turns[0] };
    await drawRows(headRows(first), { conversationOnlyRewind: null });
    const disabledRewind = native.querySelector<HTMLButtonElement>('[data-turn-sticky-header] button[aria-label="Revert to this message"]');
    expect(disabledRewind?.disabled).toBe(true);
    const target = native.querySelector<HTMLElement>('[data-turn-sticky-header] button:not(:disabled)');
    expect(target !== null).toBe(true);
    expect(target).not.toBe(disabledRewind);
    target?.focus();
    expect(document.activeElement === target).toBe(true);
    const next = { kind: 'turn' as const, key: 'turn', isLastTurn: true, turn: projectTurnRecords([prompt, step(0), step(1)]).turns[0] };
    await drawRows(headRows(next), { conversationOnlyRewind: null });
    expect(document.activeElement === target).toBe(true);
});

test('the sticky setting moves a visible prompt without replacing the turn and skips a hidden prompt', async () => {
    const rows = headRows(entryOf([]));
    useUIStore.setState({ stickyUserHeader: false });
    await drawRows(rows);
    const section = native.querySelector('[data-turn-id="prompt"]');
    expect(section?.querySelector(':scope > [data-message-id="prompt"]')).not.toBeNull();
    expect(native.querySelector('[data-turn-sticky-header]')).toBeNull();

    await act(async () => useUIStore.setState({ stickyUserHeader: true }));
    await drawRows(rows);
    expect(native.querySelector('[data-turn-id="prompt"]') === section).toBe(true);
    expect(section?.querySelector('[data-turn-sticky-header] [data-message-id="prompt"]')).not.toBeNull();

    const hidden = { ...prompt, parts: [] };
    const turn = projectTurnRecords([hidden, step(0)]).turns[0];
    await drawRows(headRows({ kind: 'turn', key: 'turn', isLastTurn: true, turn }));
    expect(native.querySelector('[data-turn-sticky-header], [data-message-id="prompt"]')).toBeNull();
});

test('the header reads Working while the turn runs, a summary once it settles, and opens its own turn', async () => {
    const header = () => native.querySelector<HTMLButtonElement>('[data-live-turn-activity] button');
    const shownText = () => {
        const copy = header()?.cloneNode(true);
        if (!(copy instanceof HTMLElement)) return undefined;
        for (const ghost of copy.querySelectorAll('[aria-hidden="true"]')) ghost.remove();
        return copy.textContent;
    };
    await drawRows(rowsOf(entryOf([step(0), step(1)]), undefined, true));
    expect(header()?.textContent).toBe('Working…');

    const entry = entryOf([step(0), step(1), final]);
    const toggles: string[] = [];
    await drawRows(rowsOf(entry), { onToggle: (id) => toggles.push(id) });
    expect(shownText()).toBe('Worked ·Explored codebase');
    expect(native.textContent).not.toContain('Checking step 0.');
    header()?.click();
    expect(toggles).toEqual(['prompt']);
    await drawRows(rowsOf(entry, true), { expansion: true });
    expect(native.textContent).toContain('Checking step 0.');
});

test('an interrupted turn without a final answer folds its prose and keeps a waiting page', async () => {
    const rendered = page('draw');
    const waiting: ToolPart = { ...rendered, state: { status: 'running', time: { start: created },
        input: { action: 'render.page', html: '<p>Pick</p>', title: 'Pick a layout', awaitAnswer: true } } };
    const messages = [step(0), assistant('draw', [waiting])];
    await drawRows(rowsOf(entryOf(messages)));
    expect(native.textContent).toContain('Checking step 0.');
    const retired = entryOf(messages, true);
    await drawRows(rowsOf(retired));
    expect(native.textContent).not.toContain('Checking step 0.');
    expect(native.querySelectorAll('iframe[title="Pick a layout"]')).toHaveLength(1);
    expect(native.querySelector('[data-html-render-status="waiting"]')).not.toBeNull();
    await drawRows(rowsOf(retired, true), { expansion: true });
    expect(native.textContent).toContain('Checking step 0.');
    expect(native.querySelectorAll('iframe')).toHaveLength(1);
});

test('accepted pages from earlier and final messages stay in order and only render once', async () => {
    const refused = page('early');
    const rejected = { ...refused, id: 'refused', state: { ...refused.state, metadata: { openchamber: { ok: false } } } };
    const entry = entryOf([
        assistant('early', [read('early'), page('early'), rejected]),
        assistant('answer', [page('answer'), text('answer', 'Public answer')], 'stop'),
    ]);
    for (const expanded of [false, true]) {
        await drawRows(rowsOf(entry, expanded), { expansion: expanded });
        const frames = [...native.querySelectorAll('iframe')];
        expect(frames.map((frame) => frame.title)).toEqual(['Page early', 'Page answer']);
        expect(frames.every((frame) => frame.getAttribute('sandbox') === 'allow-scripts allow-forms')).toBe(true);
    }
});

test('the header counts final-message calls and the folded answer leaves final reasoning out', async () => {
    const thinking: Part = { type: 'reasoning', id: 'thinking', messageID: 'answer', sessionID: sessionId,
        text: 'Reasoning before the answer', time: { start: created, end: completed } };
    const edit: ToolPart = { ...read('answer'), tool: 'edit', state: {
        status: 'completed', input: { filePath: '/project/source.ts' }, output: '',
        metadata: { diff: '@@ -1,1 +1,2 @@\n-old\n+new\n+added' }, time: { start: created, end: completed },
    } };
    const entry = entryOf([step(0), assistant('answer', [edit, thinking, text('answer', 'Public answer')], 'stop')]);
    useUIStore.setState({ collapsibleThinkingBlocks: false });
    await drawRows(rowsOf(entry));
    expect(native.querySelector('[data-live-turn-activity] button')?.textContent).toContain('Changed 1 file');
    expect(native.textContent).toContain('Public answer');
    expect(native.textContent).not.toContain('Reasoning before the answer');
    const deep = buildTimelineRows([entry], {
        expandedTurns: new Map([['prompt', true], [deepExpansionKey('prompt'), true]]), showReasoningTraces: true,
    }, []).filter((row) => row.kind !== 'turn-head');
    await drawRows(deep, { expansion: true });
    expect(native.textContent).toContain('Reasoning before the answer');
    expect(native.textContent).toContain('Public answer');
});

test('both pending workflow cards stay visible without duplication when Activity opens', async () => {
    const oldRuns = useWorkflowRunsStore.getState();
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    const runs: WorkflowRun[] = ['first', 'second'].map((id) => ({
        id, parentSessionId: sessionId, directory, name: `Workflow ${id}`, description: 'Review files',
        state: 'awaiting-approval', attempt: 0, createdAt: 1, currentPhase: null, phases: [], agents: [], steps: [], questions: [], logs: [],
    }));
    useWorkflowRunsStore.setState({ bySession: { [sessionId]: { status: 'ready', runs } } });
    const proposal = (id: string): ChatMessageEntry => assistant(id, [{
        type: 'tool', tool: 'openchamber_workflow', id, callID: id, sessionID: sessionId, messageID: id,
        state: { status: 'completed', input: { action: 'workflow.run' },
            output: JSON.stringify({ ok: true, action: 'workflow.run', data: { runId: id } }), time: { start: created, end: completed } },
    }]);
    const cards = () => [...native.querySelectorAll('[data-component="workflow-run"]')].map((card) => card.textContent);
    try {
        await drawRows(rowsOf(entryOf([proposal('first')])));
        expect(cards()).toHaveLength(1);
        const entry = entryOf([proposal('first'), proposal('second'), final]);
        await drawRows(rowsOf(entry));
        expect(cards()).toHaveLength(2);
        expect(cards()[0]).toContain('Workflow first');
        expect(cards()[1]).toContain('Workflow second');
        await drawRows(rowsOf(entry, true), { expansion: true });
        expect(cards()).toHaveLength(2);
    } finally {
        await act(async () => useWorkflowRunsStore.setState(oldRuns));
    }
});

test('the Activity summary keeps its file counts through settlement and reopening', async () => {
    const edit: ToolPart = { ...read('edit'), tool: 'edit', state: {
        status: 'completed', input: { filePath: '/project/source.ts' }, output: '',
        metadata: { diff: '@@ -1,1 +1,2 @@\n-old\n+new\n+added' }, time: { start: created, end: completed },
    } };
    const progress = assistant('edit', [text('edit', 'Editing the source.'), edit]);
    const header = () => native.querySelector('[data-live-turn-activity] button');
    await drawRows(rowsOf(entryOf([progress])));
    expect(native.textContent).toContain('Editing the source.');
    const settled = entryOf([progress, final]);
    await drawRows(rowsOf(settled));
    expect(native.textContent).not.toContain('Editing the source.');
    expect(native.textContent).toContain('All checks passed.');
    for (const expanded of [false, true]) {
        await drawRows(rowsOf(settled, expanded), { expansion: expanded });
        expect(header()?.textContent).toContain('Changed 1 file');
        expect(header()?.textContent).toContain('+2 −1');
        expect(native.textContent?.includes('Editing the source.')).toBe(expanded);
    }
    await drawRows(rowsOf(entryOf([progress, { ...final, parts: [...final.parts] }]), true), { expansion: true });
    expect(header()?.getAttribute('aria-expanded')).toBe('true');
});

const runningShell = {
    timers: 1,
    name: 'a running shell row that is not the live tail',
    row: (): RenderRow => {
        const message: ChatMessageEntry = {
            info: { id: 'shell', sessionID: sessionId, role: 'assistant', agent: 'build', providerID: 'provider', modelID: 'model', time: { created } },
            parts: [{ type: 'tool', tool: 'shell', id: 'shell-run', callID: 'shell-run', sessionID: sessionId, messageID: 'shell', state: {
                status: 'running', input: { command: 'sleep 600', description: 'Sleeping' }, time: { start: created },
            } }],
        };
        return { kind: 'ungrouped', key: 'msg:shell', entry: { kind: 'ungrouped', key: 'msg:shell', message } };
    },
    env: () => rowEnvironment({}, 'msg:later'),
};

const liveScenarios = [
    {
        name: 'the live fold head',
        timers: 0,
        row: (): RenderRow => {
            const fold = rowsOf(entryOf([step(0), step(1)]), undefined, true).find((row) => row.kind === 'turn-fold');
            if (!fold) throw new Error('Expected a live fold row');
            return fold;
        },
        env: () => rowEnvironment(),
    },
    {
        name: 'a streaming reasoning title',
        timers: 1,
        row: (): RenderRow => {
            const message: ChatMessageEntry = {
                info: { id: 'think', sessionID: sessionId, role: 'assistant', agent: 'build', providerID: 'provider', modelID: 'model', time: { created } },
                parts: [{ type: 'reasoning', id: 'think-reasoning', sessionID: sessionId, messageID: 'think', text: 'Weighing the options.', time: { start: created } }],
            };
            return { kind: 'ungrouped', key: 'msg:think', entry: { kind: 'ungrouped', key: 'msg:think', message } };
        },
        env: (): TimelineRowContextValue => ({
            ...rowEnvironment({}, 'msg:think'), sessionIsWorking: true, activeStreamingMessageId: 'think', activeStreamingPhase: 'streaming',
        }),
    },
    runningShell,
];

async function mountLive(scenario: (typeof liveScenarios)[number], animatedIndicators = true) {
    const animated = useSessionDisplayStore.getState().animatedActivityIndicators;
    useSessionDisplayStore.setState({ animatedActivityIndicators: animatedIndicators });
    await drawRows([]);
    const context = readContext?.();
    if (!context) throw new Error('Test context did not mount');
    const renderer = new NativeRowRenderer(hub, scenario.env(), context);
    const node = document.createElement('div');
    native.append(node);
    const waiting: IdleRequestCallback[] = [];
    const idle = Object.getOwnPropertyDescriptor(window, 'requestIdleCallback');
    Object.defineProperty(window, 'requestIdleCallback', { configurable: true, value: (run: IdleRequestCallback) => waiting.push(run) });
    return {
        renderer,
        context,
        setSuspended: (suspended: boolean) => act(async () => {
            renderer.setSuspended(suspended);
            for (let run = waiting.shift(); run; run = waiting.shift()) run({ didTimeout: false, timeRemaining: () => 1000 });
        }),
        slot: { key: 'live', row: scenario.row(), node },
        marks: () => node.querySelectorAll('[data-oc-shimmer]').length,
        async release() {
            await act(async () => renderer.dispose());
            if (idle) Object.defineProperty(window, 'requestIdleCallback', idle);
            else Reflect.deleteProperty(window, 'requestIdleCallback');
            useSessionDisplayStore.setState({ animatedActivityIndicators: animated });
        },
    };
}

for (const scenario of liveScenarios) {
    test(`${scenario.name} stops shimmering and beating while its transcript is hidden, and resumes when shown`, async () => {
        const live = await mountLive(scenario);
        const setInterval = spyOn(window, 'setInterval');
        const clearInterval = spyOn(window, 'clearInterval');
        const running = () => setInterval.mock.calls.length - clearInterval.mock.calls.length;
        try {
            await act(async () => {
                live.renderer.build(live.slot);
                live.renderer.commit();
            });
            expect(live.marks()).toBe(1);
            expect(running()).toBe(scenario.timers);
            await live.setSuspended(true);
            expect(live.marks()).toBe(0);
            expect(running()).toBe(0);
            await live.setSuspended(false);
            expect(live.marks()).toBe(1);
            expect(running()).toBe(scenario.timers);
        } finally {
            setInterval.mockRestore();
            clearInterval.mockRestore();
            await live.release();
        }
    });

    test(`${scenario.name} stays paused through a new row, an update and a new context while its transcript is hidden`, async () => {
        const live = await mountLive(scenario);
        try {
            await live.setSuspended(true);
            await act(async () => {
                live.renderer.build(live.slot);
                live.renderer.commit();
            });
            expect(live.marks()).toBe(0);
            await act(async () => {
                live.renderer.update({ ...live.slot, row: scenario.row() });
                live.renderer.commit();
            });
            expect(live.marks()).toBe(0);
            await act(async () => live.renderer.setEnvironment(scenario.env(), { ...live.context }));
            expect(live.marks()).toBe(0);
            await live.setSuspended(false);
            expect(live.marks()).toBe(1);
        } finally {
            await live.release();
        }
    });
}

test(`${runningShell.name} releases its duration ticker while its transcript is hidden, with animated indicators off`, async () => {
    const live = await mountLive(runningShell, false);
    const setInterval = spyOn(window, 'setInterval');
    const clearInterval = spyOn(window, 'clearInterval');
    const running = () => setInterval.mock.calls.length - clearInterval.mock.calls.length;
    try {
        await act(async () => {
            live.renderer.build(live.slot);
            live.renderer.commit();
        });
        expect(live.marks()).toBe(0);
        expect(running()).toBe(1);
        await live.setSuspended(true);
        expect(running()).toBe(0);
        await live.setSuspended(false);
        expect(running()).toBe(1);
    } finally {
        setInterval.mockRestore();
        clearInterval.mockRestore();
        await live.release();
    }
});
