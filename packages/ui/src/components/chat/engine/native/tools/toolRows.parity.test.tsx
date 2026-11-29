import { expect, test } from 'bun:test';
import React, { act } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { I18nProvider, useI18n } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import type { ToolPart as ToolPartData, ToolInput, Metadata } from '@/lib/opencode/model';
import { useGuestsStore } from '@/lib/guests/store';
import { resolveGuestToolPresentation } from '@/lib/guests/tool-presentation';
import type { InstalledGuest } from '@/lib/guests/types';
import { useDeviceInfo } from '@/lib/device';
import { useEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useUIStore } from '@/stores/useUIStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { RuntimeAPIs } from '@/lib/api/types';
import { onRowExpand } from '../../../lib/scroll/timelineScrollIntent';
import type { TurnActivityRecord } from '../../../lib/turns/types';
import { StaticToolRow } from '../../../message/parts/ProgressiveGroup';
import ToolPart from '../../../message/parts/ToolPart';
import { IslandHub } from '../islandHub';
import type { NativeContext } from '../types';
import { writeExpandedToolsCache } from '../../../message/expandedToolsCache';
import { createExpandableToolRow, createStaticToolRow } from './index';

const guest: InstalledGuest = {
    id: 'parity-catalog',
    name: 'Parity Catalog',
    icon: 'task',
    entry: 'panel/index.html',
    capabilities: { requested: [], granted: [] },
    tools: [{
        match: 'parity_catalog_list',
        name: 'Catalog',
        icon: 'checkbox-circle',
        title: 'Catalog for {input.project}',
        subtitle: '{output.total} entries',
        output: 'json',
    }],
};

let sequence = 0;
function toolPart(tool: string, input: ToolInput, status: ToolPartData['state']['status'] = 'completed', metadata: Metadata = {}, output = ''): ToolPartData {
    const id = `parity-${++sequence}`;
    const time = { start: 9_000_000_000_000, end: 9_000_000_000_200 };
    return {
        tool, type: 'tool', id, callID: id, messageID: `message-${id}`, sessionID: 'session-parity',
        state: status === 'pending' ? { status, input, raw: '' }
            : status === 'running' ? { status, input, metadata, time: { start: time.start } }
                : status === 'error' ? { status, input, error: 'Oops', metadata, time }
                    : { status, input, metadata, output, time },
    };
}

function activity(part: ToolPartData): TurnActivityRecord {
    return { kind: 'tool', id: part.id, part, turnId: '', messageId: part.messageID, partIndex: 0 };
}

function normalized(markup: Element | null): string {
    const copy = markup?.cloneNode(true);
    if (!(copy instanceof Element)) throw new Error('Missing rendered tool row');
    for (const host of copy.querySelectorAll('[data-oc-island]')) {
        while (host.firstChild) host.before(host.firstChild);
        host.remove();
    }
    for (const node of [copy, ...copy.querySelectorAll('*')]) {
        const sorted = [...node.attributes].map(({ name, value }) => [name, value] as const).sort(([a], [b]) => a.localeCompare(b));
        for (const { name } of [...node.attributes]) node.removeAttribute(name);
        for (const [name, value] of sorted) node.setAttribute(name, value);
    }
    return copy.outerHTML.replaceAll('<!-- -->', '').replaceAll('><', '>\n<');
}

function Portals({ hub }: { hub: IslandHub }) {
    const islands = React.useSyncExternalStore(hub.subscribe, hub.getSnapshot);
    return <>{islands.map(({ id, node, element }) => createPortal(element, node, id))}</>;
}

test('native tool rows match React markup and keep tool interactions on their original nodes', async () => {
    const happyWindow = new Window({ url: 'http://localhost' });
    const globals = {
        window: happyWindow, document: happyWindow.document, navigator: happyWindow.navigator,
        localStorage: happyWindow.localStorage, customElements: happyWindow.customElements,
        Node: happyWindow.Node, Text: happyWindow.Text, NodeList: happyWindow.NodeList,
        Element: happyWindow.Element, HTMLElement: happyWindow.HTMLElement, SVGElement: happyWindow.SVGElement,
        Event: happyWindow.Event, CustomEvent: happyWindow.CustomEvent, KeyboardEvent: happyWindow.KeyboardEvent,
        MutationObserver: happyWindow.MutationObserver, ResizeObserver: happyWindow.ResizeObserver,
        requestAnimationFrame: happyWindow.requestAnimationFrame.bind(happyWindow),
        cancelAnimationFrame: happyWindow.cancelAnimationFrame.bind(happyWindow),
        getComputedStyle: happyWindow.getComputedStyle.bind(happyWindow), IS_REACT_ACT_ENVIRONMENT: true,
    };
    const restore = Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    const oldGuests = useGuestsStore.getState();
    const oldFileIcons = useUIStore.getState().showToolFileIcons;
    const oldDirectory = useDirectoryStore.getState().currentDirectory;
    const reactHost = document.createElement('div');
    const nativeHost = document.createElement('div');
    document.body.append(reactHost, nativeHost);
    const root = createRoot(reactHost);
    const hub = new IslandHub();
    const frames: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (fn) => frames.push(fn);
    const drainFrames = async () => {
        while (frames.length > 0) {
            await act(async () => {
                for (const frame of frames.splice(0)) frame(0);
            });
        }
    };
    const sdk = OpenCode.make({
        baseUrl: 'http://localhost',
        fetch: async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } }),
    });
    let collected: NativeContext | undefined;
    const unavailable = (): never => { throw new Error('Unexpected runtime API call'); };
    const theme = getDefaultTheme(true);
    const themeContext: ThemeContextValue = {
        currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
        setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable,
        deleteImportedTheme: unavailable, isSystemPreference: false, setSystemPreference: unavailable,
        themeMode: 'dark', setThemeMode: unavailable, lightThemeId: getDefaultTheme(false).metadata.id,
        darkThemeId: theme.metadata.id, setLightThemePreference: unavailable, setDarkThemePreference: unavailable,
    };
    const editorCalls: { file: string; line?: number }[] = [];
    const editorRuntime: RuntimeAPIs = {
        runtime: { platform: 'web', isDesktop: false, isVSCode: false },
        editor: {
            openFile: async (file, line) => { editorCalls.push({ file, line }); },
            openDiff: unavailable,
        },
        get terminal() { return unavailable(); },
        get git() { return unavailable(); },
        get files() { return unavailable(); },
        get settings() { return unavailable(); },
        get permissions() { return unavailable(); },
        get notifications() { return unavailable(); },
        get sourceControl() { return unavailable(); },
    };
    function Capture({ children }: React.PropsWithChildren) {
        const i18n = useI18n();
        const directory = useEffectiveDirectory();
        const device = useDeviceInfo();
        const runtime = React.useContext(RuntimeAPIContext);
        const showToolFileIcons = useUIStore((state) => state.showToolFileIcons);
        collected = {
            islands: hub, i18n, directory, device, sessionId: 'session-parity',
            settings: { showToolFileIcons },
            toolRows: {
                runtime, mobileActions: null, openChatLink: () => {}, themeVariant: 'dark',
                skillsByName: new Map(), resolvePresentation: resolveGuestToolPresentation,
            },
        };
        return <>{children}<Portals hub={hub} /></>;
    }
    const render = async (children: React.ReactNode, runtime: RuntimeAPIs | null = null) => {
        await act(async () => {
            root.render(
                <RuntimeAPIContext.Provider value={runtime}>
                    <ThemeSystemContext.Provider value={themeContext}>
                        <SyncProvider sdk={sdk} directory="/repo"><I18nProvider><Capture>{children}</Capture></I18nProvider></SyncProvider>
                    </ThemeSystemContext.Provider>
                </RuntimeAPIContext.Provider>,
            );
        });
        if (!collected) throw new Error('Missing native context');
        return collected;
    };
    const attach = async (element: HTMLElement) => {
        nativeHost.replaceChildren(element);
        await act(async () => hub.commit());
    };
    const unmount = async (view: { dispose(): void }) => {
        await act(async () => {
            view.dispose();
            hub.commit();
        });
        nativeHost.replaceChildren();
    };

    try {
        useGuestsStore.setState({ status: 'ready', guests: [guest], runtimeKey: 'test-parity' });
        useDirectoryStore.setState({ currentDirectory: '/repo' });
        const patch = { files: [{ file: 'src/a.ts', additions: 7, deletions: 3 }, { file: 'src/b.ts', additions: 0, deletions: 2 }] };
        const expandable = [
            toolPart('edit', { path: 'src/a.ts' }, 'pending'),
            toolPart('edit', { path: 'src/a.ts' }, 'running'),
            toolPart('edit', { path: 'src/a.ts' }, 'error'),
            toolPart('edit', { path: 'src/a.ts' }, 'completed', { files: [patch.files[0]] }),
            toolPart('write', { path: 'src/a.ts', content: 'one\ntwo' }),
            toolPart('patch', { patch: '*** Begin Patch\n*** Update File: src/a.ts\n*** End Patch' }, 'running'),
            toolPart('patch', {}, 'completed', patch),
            toolPart('bash', { command: 'pwd', description: 'Working directory' }, 'running'),
            toolPart('shell', { command: 'pwd' }),
            toolPart('shell', { command: 'pwd' }, 'completed', { status: 'running', shellID: 'sh_parity' }, 'Background'),
            toolPart('shell', { command: 'pwd' }, 'error', { interrupted: true }),
            toolPart('subagent', { agent: 'explore', description: 'Find references' }, 'completed', { sessionID: 'ses_child_parity' }),
            toolPart('task', { subagent_type: 'explore', description: 'Find references' }),
            toolPart('todowrite', { todos: [{ content: 'Write tests', status: 'in_progress' }] }),
            toolPart('question', { questions: [{ header: 'Theme', question: 'Which theme?' }] }),
            toolPart('mcp_tasks_list', { description: 'MCP tasks' }),
            toolPart('parity_catalog_list', { project: 'Demo' }, 'completed', {}, '{"total":3}'),
        ];
        const staticParts = [
            toolPart('read', { path: '/repo/src/a.ts', offset: 4 }),
            toolPart('read', { path: '/repo/diagram.png' }),
            toolPart('glob', { pattern: '**/*.ts' }, 'running'),
            toolPart('grep', { pattern: 'function' }),
            toolPart('list', { path: 'src' }),
            toolPart('webfetch', { url: 'https://example.org/guide' }),
            toolPart('skill', { id: 'review' }, 'completed', { name: 'review', directory: '/repo/.agents/skills/review' }),
        ];
        for (const showToolFileIcons of [true, false]) {
            await act(async () => useUIStore.setState({ showToolFileIcons }));
            for (const part of expandable) {
                const input = { part, animateTailText: false, failureReason: 'Exited' };
                const context = await render(<ToolPart key={part.id} {...input} isExpanded={false} onToggle={() => {}} isMobile={false} />);
                const view = createExpandableToolRow(input, context);
                await attach(view.element);
                expect(normalized(view.element)).toBe(normalized(reactHost.firstElementChild));
                await unmount(view);
            }
            for (const part of staticParts) {
                const input = { toolName: part.tool, activities: [activity(part)], animateTailText: false };
                const context = await render(<StaticToolRow key={part.id} {...input} />);
                const view = createStaticToolRow(input, context);
                await attach(view.element);
                expect(normalized(view.element)).toBe(normalized(reactHost.firstElementChild));
                if (part.tool === 'webfetch') {
                    await act(async () => {
                        reactHost.querySelector('img')?.dispatchEvent(new Event('error'));
                        view.element.querySelector('img')?.dispatchEvent(new Event('error'));
                    });
                    view.update(input, context);
                    expect(normalized(view.element)).toBe(normalized(reactHost.firstElementChild));
                }
                await unmount(view);
            }
        }

        const editorPatch = toolPart('patch', {}, 'completed', patch);
        const editorPatchInput = { part: editorPatch, animateTailText: false };
        const editorContext = await render(<ToolPart {...editorPatchInput} isExpanded={false} onToggle={() => {}} isMobile={false} />, editorRuntime);
        const editorView = createExpandableToolRow(editorPatchInput, editorContext);
        await attach(editorView.element);
        expect(normalized(editorView.element)).toBe(normalized(reactHost.firstElementChild));
        editorView.element.querySelector<HTMLElement>('button')?.click();
        expect(editorCalls).toEqual([{ file: '/repo/src/a.ts', line: undefined }]);
        expect(editorView.element.lastElementChild?.getAttribute('aria-hidden')).toBe('true');
        await unmount(editorView);

        const expandedShell = toolPart('shell', { command: 'echo example' }, 'completed', {}, 'example');
        const expandedInput = { part: expandedShell, animateTailText: false };
        writeExpandedToolsCache(expandedShell.messageID, new Set([expandedShell.id]));
        const expandedContext = await render(<ToolPart {...expandedInput} isExpanded onToggle={() => {}} isMobile={false} />);
        const expandedView = createExpandableToolRow(expandedInput, expandedContext);
        await attach(expandedView.element);
        expect(normalized(expandedView.element)).toBe(normalized(reactHost.firstElementChild));
        writeExpandedToolsCache(expandedShell.messageID, new Set());
        await unmount(expandedView);

        const image = staticParts[1];
        const imageInput = { toolName: 'read', activities: [activity(image)], animateTailText: false };
        happyWindow.happyDOM.setViewport({ width: 390, height: 844 });
        Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
        await act(async () => happyWindow.dispatchEvent(new happyWindow.Event('resize')));
        await drainFrames();
        const mobile = await render(<StaticToolRow {...imageInput} />);
        expect(mobile.device.isMobile).toBe(true);
        const mobileView = createStaticToolRow(imageInput, mobile);
        await attach(mobileView.element);
        expect(normalized(mobileView.element)).toBe(normalized(reactHost.firstElementChild));
        await unmount(mobileView);

        const editing = toolPart('edit', { path: 'src/a.ts' });
        const input = { part: editing, animateTailText: false };
        const context = await render(null);
        const view = createExpandableToolRow(input, context);
        await attach(view.element);
        const mutations: MutationRecord[] = [];
        const observer = new MutationObserver((records) => mutations.push(...records));
        observer.observe(view.element, { subtree: true, childList: true, attributes: true, characterData: true });
        const status = { ...editing, state: { ...editing.state, status: 'error' as const, input: editing.state.input, error: 'Oops', time: { start: 1, end: 2 } } };
        view.update({ ...input, part: status }, context);
        await happyWindow.happyDOM.waitUntilComplete();
        mutations.push(...observer.takeRecords());
        observer.disconnect();
        expect(mutations.map(({ type, attributeName, target }) => [type, attributeName, target instanceof Element ? target.tagName : target.nodeName])).toEqual([
            ['attributes', 'style', 'DIV'],
            ['attributes', 'style', 'SPAN'],
        ]);

        const header = view.element.querySelector<HTMLElement>('[role="button"]')!;
        const body = view.element.lastElementChild!;
        const chronology: (string | null)[] = [];
        const unsubscribe = onRowExpand(nativeHost, () => chronology.push(body.getAttribute('aria-hidden')));
        await act(async () => header.click());
        expect(chronology).toEqual(['true']);
        expect(body.getAttribute('aria-hidden')).toBe('false');
        expect(body.childElementCount).toBe(0);
        await drainFrames();
        expect(body.firstElementChild?.className).toBe('relative ms-2 ps-3 pt-1 pb-2');
        expect(hub.getSnapshot().filter((island) => island.node === body)).toHaveLength(1);
        await act(async () => header.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })));
        expect(body.getAttribute('aria-hidden')).toBe('true');
        expect(body.childElementCount).toBe(0);
        expect(chronology).toEqual(['true']);
        await act(async () => header.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
        expect(chronology).toEqual(['true', 'true']);
        await unmount(view);
        const rebuilt = createExpandableToolRow({ ...input, part: status }, context);
        await attach(rebuilt.element);
        expect(rebuilt.element.lastElementChild?.getAttribute('aria-hidden')).toBe('false');
        expect(rebuilt.element.lastElementChild?.childElementCount).toBe(1);
        await drainFrames();
        await unmount(rebuilt);
        unsubscribe();
    } finally {
        await act(async () => root.unmount());
        useGuestsStore.setState(oldGuests);
        useUIStore.setState({ showToolFileIcons: oldFileIcons });
        useDirectoryStore.setState({ currentDirectory: oldDirectory });
        await happyWindow.happyDOM.abort();
        for (const [key, descriptor] of restore) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
    }
});
