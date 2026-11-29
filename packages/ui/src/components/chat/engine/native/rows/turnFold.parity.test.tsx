import React, { act } from 'react';
import { afterEach, beforeAll, beforeEach, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { AssistantMessage, Part, ToolPart } from '@/lib/opencode/model';
import { useUIStore } from '@/stores/useUIStore';
import { SyncProvider } from '@/sync/sync-context';
import ChatMessage from '../../../ChatMessage';
import { ChatColumnSessionContext } from '../../../chatColumnSession';
import { TurnFold, TurnPagesRow } from '../../../components/LiveTurnActivity';
import { LiveFinalActivityContext, LiveTurnHoistedPagesContext, ShownPartStreamPhaseContext } from '../../../components/liveActivityContext';
import { NestedRow } from '../../../components/NestedRow';
import { useTurnFoldContexts } from '../../../components/useTurnFold';
import { projectTurnRecords } from '../../../lib/turns/projectTurnRecords';
import { buildTimelineRows } from '../../../lib/turns/timelineRows';
import type { ChatMessageEntry } from '../../../lib/turns/types';
import { loadMarkdownRendererModule } from '../../../markdownRendererLoader';
import { MessageSliceContext } from '../../../message/messageSliceContext';
import { TimelineNotice } from '../../../message/TimelineNotice';
import type { StreamPhase } from '../../../message/types';
import { createLiveTailStore } from '../../../timeline/liveTailStore';
import type { TimelineRowContextValue } from '../../../timeline/timelineRowContext';
import { messageRowInputs, turnMessageState } from '../../../timeline/turnMessageRows';
import type { RenderRow, TurnEntry } from '../../../timeline/types';
import { canonicalChildren } from '../canonicalHtml';
import { dropTooltipWiring } from '../testing/parity';
import { IslandHost } from '../IslandHost';
import { TranscriptSelectionMenu } from '../TranscriptSelectionMenu';
import { IslandHub } from '../islandHub';
import { useNativeContext } from '../useNativeContext';
import { RowView } from './rowView';

const unavailable = (): never => { throw new Error('Unexpected runtime API call'); };
const runtime: RuntimeAPIs = {
    runtime: { platform: 'web', isDesktop: false, isVSCode: false },
    get terminal() { return unavailable(); },
    get git() { return unavailable(); },
    files: { listDirectory: unavailable, search: unavailable, createDirectory: unavailable },
    get settings() { return unavailable(); },
    get permissions() { return unavailable(); },
    get notifications() { return unavailable(); },
    get sourceControl() { return unavailable(); },
};
const theme = getDefaultTheme(false);
const themeContext: ThemeContextValue = {
    currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
    setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable,
    deleteImportedTheme: unavailable, isSystemPreference: false, setSystemPreference: unavailable,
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
const settledPhase = (): StreamPhase => 'completed';
const text = (messageID: string, content: string): Part => ({
    type: 'text', id: `${messageID}-text`, sessionID: sessionId, messageID, text: content, time: { start: created, end: completed },
});
function read(messageID: string, index = 0): ToolPart {
    const id = `${messageID}-read-${index}`;
    return { type: 'tool', tool: 'read', id, callID: id, sessionID: sessionId, messageID, state: {
        status: 'completed', input: { filePath: `/project/file-${index}.ts` }, output: 'ok', time: { start: created, end: completed },
    } };
}
function page(messageID: string): Part {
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
const stepList = (count: number) => Array.from({ length: count }, (_, index) => step(index));
const prompt: ChatMessageEntry = { info: { id: 'prompt', sessionID: sessionId, role: 'user', time: { created } }, parts: [text('prompt', 'Run the checks.')] };
const final = assistant('answer', [read('answer'), text('answer', 'All checks passed.')], 'stop');
const entryOf = (messages: ChatMessageEntry[], hasLaterAssistant = false): TurnEntry => ({
    kind: 'turn', key: 'turn', isLastTurn: true, hasLaterAssistant, turn: projectTurnRecords([prompt, ...messages]).turns[0],
});

let browser: Window;
let root: Root;
let host: HTMLDivElement;
let native: HTMLDivElement;
let hub: IslandHub;
let saved: Map<string, PropertyDescriptor | undefined>;
let previousSettings: ReturnType<typeof useUIStore.getState>;
const built = new Map<string, { view: RowView; node: HTMLElement }>();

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
    useUIStore.setState({ showReasoningTraces: true, showLiveActivityPreview: true, showSplitAssistantMessageActions: false, userMessageRenderingMode: 'plain' });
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

function RowsOracle({ entry, rows, open, closed }: { entry: TurnEntry; rows: RenderRow[]; open: boolean; closed: boolean }) {
    const { turn } = entry;
    const finalId = rows.find((row) => row.kind === 'turn-fold')?.finalMessageId;
    const { hoistedPages, finalContext } = useTurnFoldContexts(turn, entry.hasLaterAssistant === true, open, finalId);
    const state = turnMessageState(turn, null);
    const drawMessage = (message: ChatMessageEntry) => <ChatMessage key={message.info.id} message={message}
        {...messageRowInputs(turn, state, message, { isLastTurn: true, sessionIsWorking: false })} />;
    return <ShownPartStreamPhaseContext.Provider value={settledPhase}>
        <LiveTurnHoistedPagesContext.Provider value={hoistedPages}>
            {rows.map((row) => {
                if (row.kind === 'ungrouped') return null;
                let content: React.ReactNode;
                if (row.kind === 'turn-fold') {
                    content = <TurnFold turn={turn} expanded={open} closed={closed} finalMessageId={finalId}
                        hasLaterAssistant={entry.hasLaterAssistant === true} onToggle={noop} renderMessage={drawMessage} />;
                } else if (row.kind === 'turn-pages') content = <TurnPagesRow turn={turn} />;
                else if (row.kind === 'turn-message') {
                    const message = state.assistantById.get(row.messageId);
                    if (message) content = <MessageSliceContext.Provider value={row.slice}>
                        <LiveFinalActivityContext.Provider value={row.final ? finalContext : null}>
                            {drawMessage(message)}
                        </LiveFinalActivityContext.Provider>
                    </MessageSliceContext.Provider>;
                }
                return <NestedRow key={row.key} depth={row.depth}>
                    <div className={row.gapBelow ? 'relative w-full pb-2' : 'relative w-full'} data-turn-row={turn.turnId} data-row-key={row.key}>{content}</div>
                </NestedRow>;
            })}
        </LiveTurnHoistedPagesContext.Provider>
    </ShownPartStreamPhaseContext.Provider>;
}

let readContext: (() => ReturnType<typeof useNativeContext>) | undefined;
function CaptureContext() {
    const context = useNativeContext(hub, sessionId, directory);
    readContext = () => context;
    return <IslandHost hub={hub} />;
}

type DrawOptions = { oracle?: React.ReactNode; expansion?: boolean; onToggle?: (id: string) => void };
async function drawRows(rows: RenderRow[], options: DrawOptions = {}) {
    const env: TimelineRowContextValue = {
        turnExpansion: new Map(options.expansion === undefined ? [] : [['prompt', options.expansion]]),
        onToggleTurnActivity: options.onToggle ?? noop, shouldAnimateUserMessage: () => false, onUserAnimationConsumed: noop,
        streamingTailKey: null, liveTail: createLiveTailStore(), sessionIsWorking: false,
        activeStreamingMessageId: null, activeStreamingPhase: null,
    };
    await act(async () => root.render(
        <RuntimeAPIContext.Provider value={runtime}>
            <SyncProvider sdk={sdk} directory={directory}>
                <ThemeSystemContext.Provider value={themeContext}>
                    <I18nProvider>
                        <ChatColumnSessionContext.Provider value={{ sessionId, directory }}>
                            <div data-react="">{options.oracle}</div>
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

function rowsOf(entry: TurnEntry, expanded?: boolean) {
    return buildTimelineRows([entry], {
        collapsedActivity: true, expandedTurns: new Map(expanded === undefined ? [] : [[entry.turn.turnId, expanded]]), showReasoningTraces: true,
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

function compareMarkup() {
    const expected = host.querySelector<HTMLDivElement>('[data-react]');
    if (!expected) throw new Error('React rows did not mount');
    const actual = document.createElement('div');
    for (const row of native.children) actual.append(...[...row.childNodes].map((node) => node.cloneNode(true)));
    expect(normalized(actual).replaceAll('><', '>\n<')).toBe(normalized(expected).replaceAll('><', '>\n<'));
}

async function compare(entry: TurnEntry, expansion?: boolean) {
    const rows = rowsOf(entry, expansion);
    const oracle = <RowsOracle entry={entry} rows={rows} open={expansion === true} closed={expansion === false} />;
    await drawRows(rows, { oracle, expansion });
    compareMarkup();
}

test('live preview draws exactly the newest seven activity rows', async () => {
    await compare(entryOf(stepList(5)));
    expect(native.textContent).not.toContain('Checking step 0.');
    expect(native.querySelectorAll('[data-live-activity-content] [data-message-id]')).toHaveLength(4);
});

test('settled final has two aria-controls targets and the collapse removes its children', async () => {
    await compare(entryOf([step(0), final]));
    const button = native.querySelector('[data-live-turn-activity] button');
    expect(button?.getAttribute('aria-controls')).toBe('turn-activity-prompt turn-final-activity-prompt');
    expect(native.querySelector('#turn-activity-prompt')?.childElementCount).toBe(0);
    expect(native.querySelector('#turn-final-activity-prompt')?.childElementCount).toBe(0);
});

test('expanded and explicitly closed match the corresponding React rows', async () => {
    const entry = entryOf([step(0), step(1)]);
    await compare(entry, true);
    expect(native.querySelector('[data-live-turn-activity] [data-live-activity-content]')).toBeNull();
    await compare(entry, false);
    expect(native.querySelector('#turn-activity-prompt')?.childElementCount).toBe(0);
});

test('a hoisted page sits between the steps in the live preview and in the expanded row list', async () => {
    const entry = entryOf([step(0), assistant('draw', [page('draw')]), step(2)]);
    await compare(entry);
    const markup = native.innerHTML;
    const title = markup.indexOf('title="Page draw"');
    expect(title).toBeGreaterThan(markup.indexOf('Checking step 0.'));
    expect(markup.indexOf('Checking step 2.')).toBeGreaterThan(title);
    expect(native.querySelectorAll('iframe')).toHaveLength(1);
    await compare(entry, true);
    expect(native.querySelector('[data-row-key^="pages:"] iframe')).not.toBeNull();
});

test('retired steps below a page remain visible unless explicitly closed', async () => {
    const entry = entryOf([step(0), assistant('draw', [page('draw')]), step(2)], true);
    await compare(entry);
    expect(native.textContent).not.toContain('Checking step 0.');
    expect(native.textContent).toContain('Checking step 2.');
    await compare(entry, false);
    expect(native.textContent).not.toContain('Checking step 2.');
    expect(native.querySelectorAll('iframe')).toHaveLength(1);
});

test('failed turns preview the failed step even with live preview disabled', async () => {
    useUIStore.setState({ showLiveActivityPreview: false });
    await compare(entryOf([assistant('stopped', [text('stopped', 'I ran the checks.'), read('stopped')], 'error', { type: 'aborted', message: 'Stopped' })]));
    expect(native.querySelector('#turn-activity-prompt')?.getAttribute('aria-hidden')).toBe('false');
});

test('ungrouped prompts and timeline notices use the old top-level markup', async () => {
    const notice: ChatMessageEntry = { info: { id: 'notice', sessionID: sessionId, role: 'compaction',
        time: { created }, status: 'completed', reason: 'auto', summary: '' }, parts: [] };
    const userRow: RenderRow = { kind: 'ungrouped', key: 'user', entry: { kind: 'ungrouped', key: 'user', message: prompt, isFirstRow: true } };
    const noticeRow: RenderRow = { kind: 'ungrouped', key: 'notice', entry: { kind: 'ungrouped', key: 'notice', message: notice, isFirstRow: false } };
    await drawRows([userRow, noticeRow], { oracle: <><ChatMessage message={prompt} /><TimelineNotice message={notice.info} isFirstRow={false} /></> });
    compareMarkup();
});

test('the selection menu holds both the current trim and the page split until it closes', async () => {
    const steps = stepList(5);
    const first = entryOf([...steps.slice(0, 3), assistant('draw', [page('draw')]), ...steps.slice(3)]);
    await drawRows(rowsOf(first));
    const selected = native.querySelector('[data-message-id="step-3"] p')?.firstChild;
    const visibleFirst = native.querySelector('[data-message-id="step-1"]');
    if (!selected || !visibleFirst) throw new Error('Expected the visible activity preview');
    const range = document.createRange();
    range.setStart(selected, 0);
    range.setEnd(selected, 8);
    const selection = document.getSelection();
    await act(async () => {
        selection?.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
    });
    const next = entryOf([...first.turn.assistantMessages, assistant('later', [page('later'), text('later', 'Later page.'), read('later')]), step(6)]);
    await drawRows(rowsOf(next));
    expect(native.contains(visibleFirst)).toBe(true);
    expect(native.querySelector('#turn-activity-prompt [data-message-id="step-3"]')).toBeNull();
    await act(async () => {
        selection?.removeAllRanges();
        document.dispatchEvent(new Event('selectionchange'));
    });
    expect(native.contains(visibleFirst)).toBe(false);
    expect(native.querySelector('#turn-activity-prompt [data-message-id="step-3"]')).not.toBeNull();
});

test('glides the retained anchor after trim and only toggles the addressed turn', async () => {
    const toggles: string[] = [];
    const onToggle = (id: string) => toggles.push(id);
    const steps = stepList(4);
    await drawRows(rowsOf(entryOf(steps)), { onToggle });
    const rows = native.querySelector('#turn-activity-prompt > div');
    const anchor = rows?.lastElementChild;
    if (!rows || !anchor) throw new Error('Expected mounted preview rows');
    const animations: Keyframe[][] = [];
    Object.defineProperties(rows, {
        getAnimations: { value: () => [] },
        animate: { value: (keyframes: Keyframe[]) => { animations.push(keyframes); } },
    });
    Object.defineProperty(anchor, 'getBoundingClientRect', {
        value: () => new DOMRect(0, [...rows.children].indexOf(anchor) * 32, 0, 0),
    });
    await drawRows(rowsOf(entryOf([...steps, step(4)])), { onToggle });
    expect(animations).toEqual([[{ transform: 'translateY(32px)' }, { transform: 'translateY(0)' }]]);
    native.querySelector<HTMLButtonElement>('[data-live-turn-activity] button')?.click();
    expect(toggles).toEqual(['prompt']);
});

const headRows = (entry: TurnEntry) => buildTimelineRows([entry], {
    collapsedActivity: true, expandedTurns: new Map(), showReasoningTraces: true,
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
    await drawRows(headRows(first));
    const target = native.querySelector<HTMLElement>('[data-turn-sticky-header] button');
    expect(target !== null).toBe(true);
    target?.focus();
    expect(document.activeElement === target).toBe(true);
    const next = { kind: 'turn' as const, key: 'turn', isLastTurn: true, turn: projectTurnRecords([prompt, step(0), step(1)]).turns[0] };
    await drawRows(headRows(next));
    expect(document.activeElement === target).toBe(true);
});
